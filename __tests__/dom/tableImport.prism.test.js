const { privateWitnessTest } = require('../../test-support/privateWitness');
const PRIVATE_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=private-native-fixture-provisioning] Private native file unavailable.';
const DIRECTORY_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=external-fixture-provisioning] Private native reference directory unavailable.';
const fs = require('fs');
const path = require('path');
const IMPORT_BASELINE_PATH = path.join(__dirname, '../fixtures/prism-binary/v10/controlled/individual-baseline.prism');
const IMPORT_BASELINE_KEY = 'GRAPHITIX_PRISM_TABLE_IMPORT_BASELINE';
if (!process.env[IMPORT_BASELINE_KEY] && fs.existsSync(IMPORT_BASELINE_PATH)) {
  process.env[IMPORT_BASELINE_KEY] = IMPORT_BASELINE_PATH;
}
const prismThicknessToCssPixels = points => points === 0
  ? 0
  : 0.9576 * points + 0.9592;

privateWitnessTest(describe, IMPORT_BASELINE_KEY, 'file', PRIVATE_WITNESS_REASON)('tableImport Prism import mappings', () => {
  let alertSpy;

  beforeEach(() => {
    jest.resetModules();
    alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
    global.JSZip = require('jszip');
    window.JSZip = global.JSZip;
    global.pako = require('pako');
    window.pako = global.pako;
    require('../../js/shared/projectNotes.js');
    require('../../js/shared/tableImport.js');
  });

  afterEach(() => {
    alertSpy?.mockRestore();
    delete window.Main;
    delete global.Main;
    delete global.JSZip;
    delete window.JSZip;
    delete global.pako;
    delete window.pako;
  });

  async function importPrismBuffer(fileBuffer, fixtureName, dataset = {}, options = {}) {
    const prismFile = new window.File([fileBuffer], fixtureName, {
      type: 'application/octet-stream'
    });
    const input = document.createElement('input');
    input.type = 'file';
    Object.assign(input.dataset, dataset);
    Object.defineProperty(input, 'files', {
      value: [prismFile],
      configurable: true
    });
    const result = await window.Shared.tableImport.openFile(input, {
      ...options,
      onRows: options.onRows || (rows => ({
        rows: rows.length,
        cols: rows[0]?.length || 0,
        importedRows: rows
      }))
    });
    if (result?.prismSourceTable && Array.isArray(result.importedRows)) {
      require('../../js/shared/linkedDatasets.js');
      expect(window.Shared.linkedDatasets.projectData(result.prismSourceTable.data,
        result.prismSourceTable.projection)).toEqual(result.importedRows);
    }
    return result;
  }

  privateWitnessTest(test,'GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE','file',PRIVATE_WITNESS_REASON)('admits independently authored grouped Heatmap only through its raw source',async()=>{
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    require('../../js/shared/quantitativeRamp.js');
    require('../../js/shared/heatmapScaleModel.js');
    require('../../js/shared/hot.js');
    const bytes=fs.readFileSync(process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE);
    const result=await importPrismBuffer(bytes,'grouped-heatmap.prism',{}, {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
    const graph=result.prismWorkspaceImport.views.find(view=>view.graphId==='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A');
    if(!graph?.groupedReductionPlan) throw new Error(JSON.stringify({graph,native:result.prismNativeTableViews.map(v=>({sheetId:v.sheetId,tableUid:v.tableUid,dataShape:v.dataShape,sourceDatasetIds:v.sourceDatasetIds}))}));
    expect(graph).toMatchObject({prismMeta:{component:'heatmap',supported:true},groupedReductionPlan:{palette:'magma-256',
      recipe:{method:'cv'},rows:5,columns:4,legendTickCount:3,matrixAppearance:{missingMarker:'cross',matrixBorder:true,rowLabels:'left',columnLabels:'bottom',columnRotation:'horizontal',cellGrid:false,colorBarWidthPx:24.5}}});
    expect(graph.groupedReductionPlan.matrixAppearance.colorBarTickCount).toBeUndefined();
    expect(result.prismWorkspaceImport.views.find(view=>view.id===graph.groupedReductionPlan.sourceViewId)?.prismMeta).toMatchObject({supported:true,component:'box',tableFormat:'grouped'});
  });

  privateWitnessTest(test,'GRAPHITIX_PRISM_RAW_HEATMAP_FIXTURE','file',PRIVATE_WITNESS_REASON)('recognizes source-bound raw Heatmaps while gating native tick and title placement',async()=>{
    const bytes=fs.readFileSync(process.env.GRAPHITIX_PRISM_RAW_HEATMAP_FIXTURE);
    const result=await importPrismBuffer(bytes,'heatmap-tests.prism',{}, {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
    const graphIds=[
      '96FE1785-C3B8-4ECF-8755-86BBEF5865D8',
      '7EE201D8-A34C-46AC-99A4-92CF0686B476'
    ];
    const graphs=graphIds.map(graphId=>result.prismWorkspaceImport.views.find(view=>view.graphId===graphId));
    expect(graphs).toHaveLength(2);
    for(const graph of graphs){
      expect(graph.prismMeta).toMatchObject({supported:false,unsupportedReason:expect.stringContaining('inward color bar ticks')});
      expect(graph.graphDataSetIds).toHaveLength(3);
      expect(graph.graphPlotIds).toHaveLength(3);
      expect(graph.rawValueHeatmapPresentation).toMatchObject({view:'values',showValues:false,matrixExtentPt:144,
        matrixAppearance:{squareFrame:true,colorBarWidthPx:24,colorBarGapPx:24,rowLabels:'hidden',columnLabels:'bottom',columnRotation:'horizontal',
          cellGrid:false,matrixBorder:true,colorBarTickCount:3},
        clusterControlsTouched:true,
        valueScale:{min:-5,max:5},
        colors:{negative:'#0000ff',zero:'#ffffff',positive:'#ff6304'}});
    }
    expect(graphs.map(graph=>graph.rawValueHeatmapPresentation.yLabel)).toEqual([
      'H3K27me3 signal norm. to mock','genes'
    ]);

    const zip=await window.JSZip.loadAsync(bytes);
    const graphBytes=await zip.file(`graphs/${graphIds[0]}/data.bin`).async('nodebuffer');
    const prismBinary=require('../../js/shared/prismBinary');
    const outer=prismBinary.parseOuter(graphBytes);
    const selector=outer.records.find(record=>record.type===0x00fe&&record.size===12);
    expect(selector).toBeTruthy();
    graphBytes.writeUInt32LE(9,selector.start+4);
    const unsupported=prismBinary.extractGraphFamilyEvidence(prismBinary.parseOuter(graphBytes));
    expect(unsupported.family).toBe('series');
    expect(unsupported.evidence.rawValueHeatmap).toBeNull();
  });

  privateWitnessTest(test,'GRAPHITIX_PRISM_INSERTED_CONDITIONS_DIR','directory',DIRECTORY_WITNESS_REASON)('retains the physical condition extent of native grouped blank and labelled insertions',async()=>{
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    require('../../js/shared/hot.js');
    for(const [variant,label] of [['blank',''],['labelled','Condition 2']]){
      const file=path.join(process.env.GRAPHITIX_PRISM_INSERTED_CONDITIONS_DIR,`ui-insert-${variant}.prism`);
      const bytes=fs.readFileSync(file);
      const result=await importPrismBuffer(bytes,path.basename(file),{}, {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
      const views=result.prismWorkspaceImport.views;
      const computed=views.filter(view=>view.groupedReductionPlan);
      expect(computed.map(view=>view.graphId).sort()).toEqual(['14AAB5A3-47B4-4AF9-AE05-C5544A2A176A','49C4D8FE-2914-46E3-B95D-0D36F1DC3DA5']);
      const source=views.find(view=>view.id===computed[0].groupedReductionPlan.sourceViewId);
      expect(source).toMatchObject({graphId:'04C62E6E-C76B-479F-8CAA-29CBE9C94D1D',prismMeta:{supported:true,component:'box',tableFormat:'grouped'}});
      for(const view of computed) expect(view.groupedReductionPlan).toMatchObject({rows:5,columns:4,sourceViewId:source.id});
      const imported=await importPrismBuffer(bytes,path.basename(file),{}, {prismTableId:source.tableId,prismGraphId:source.graphId,suppressPrismBatch:true,renameTab:false});
      const labels=['Baseline',label,'Week 1','Week 2','Week 3'];
      expect(imported.prismMeta.conditionLabels).toEqual(labels);
      expect(imported.importedRows[1]).toEqual(Array.from({length:4},()=>labels).flat());
      expect(imported.prismSourceTable.data.slice(1).map(row=>row[0])).toEqual(labels);
      expect(imported.importedRows.slice(2).map(row=>[row[1],row[6],row[11],row[16]])).toEqual(Array.from({length:8},()=>['','','','']));
    }
  });

  privateWitnessTest(test,'GRAPHITIX_PRISM_DELETED_CONDITION','file',PRIVATE_WITNESS_REASON)('separates retained native table capacity from occupied grouped conditions after deletion',async()=>{
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    require('../../js/shared/hot.js');
    const bytes=fs.readFileSync(process.env.GRAPHITIX_PRISM_DELETED_CONDITION);
    const result=await importPrismBuffer(bytes,'deleted-condition.prism',{}, {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
    const views=result.prismWorkspaceImport.views;
    const computed=views.filter(view=>view.groupedReductionPlan);
    expect(computed.map(view=>view.graphId).sort()).toEqual(['14AAB5A3-47B4-4AF9-AE05-C5544A2A176A','49C4D8FE-2914-46E3-B95D-0D36F1DC3DA5']);
    const source=views.find(view=>view.id===computed[0].groupedReductionPlan.sourceViewId);
    expect(source).toMatchObject({graphId:'04C62E6E-C76B-479F-8CAA-29CBE9C94D1D',prismMeta:{supported:true,component:'box',tableFormat:'grouped'}});
    for(const view of computed) expect(view.groupedReductionPlan).toMatchObject({rows:3,columns:4,sourceViewId:source.id});
    const imported=await importPrismBuffer(bytes,'deleted-condition.prism',{}, {prismTableId:source.tableId,prismGraphId:source.graphId,suppressPrismBatch:true,renameTab:false});
    const labels=['Baseline','Week 2','Week 3'];
    expect(imported.prismMeta.conditionLabels).toEqual(labels);
    expect(imported.importedRows[1]).toEqual(Array.from({length:4},()=>labels).flat());
    const {data,projection}=imported.prismSourceTable;
    const rowIds=data.map((_,i)=>i),columnIds=data[0].map((_,i)=>i);
    const record={cells:data,rowIds,columnIds,nextRowId:data.length,revision:0};
    const payload={type:'box',data:imported.importedRows,config:{tableFormat:'grouped',grouped:{groups:imported.prismMeta.groupLabels,conditions:labels,replicatesPerGroup:3}}};
    const api=window.Shared.linkedDatasets;
    const binding={projection:{...projection,sourceRowIds:rowIds,sourceColumnIds:columnIds}};
    const roles=api.describeProjectedGroupedConditions(payload,binding,record);
    expect(roles?.sourceRows).toEqual([1,2,3]);
  });

  test('selected native OLS graph requests ordinary recomputation without a saved result flag', async () => {
    const file=path.join(__dirname,'..','fixtures','prism-binary','v10','controlled','linear-replicates-individual-1715.prism');
    const imported=await importPrismBuffer(fs.readFileSync(file),path.basename(file),{},
      {prismTableOnly:true,componentKey:'scatter',suppressPrismBatch:true});
    const planner=window.Shared.prismAnalyses;
    const original=imported.prismAnalyses.find(def=>def.analysisClass==='SIMPLE_LINEAR_REGRESSION');
    expect(original).toBeTruthy();
    const definition=JSON.parse(JSON.stringify(original));
    definition.nativeDescriptor.sheet.isCalculated=false;
    const source=imported.prismSourceBinding;
    const sourceId=source.datasetIds[0];
    const analysisId=definition.nativeDescriptor.uid;
    const graphId='synthetic-graph';
    // Controlled receipt with real source/recipe and synthetic native graph
    // identities. The actual legacy/native pair is tested in the browser.
    const plan={graphId,sourceSheetId:source.dataSheetId,analysisId,
      observedSourceDatasetIds:[sourceId],observedResultDatasetIds:[sourceId],
      observedPlotIds:[11],omittedPlotIds:[7],verifiedFitPlotIds:[7]};
    const fixture={...imported,prismAnalyses:[definition],
      prismSourceBinding:{...source,sourceTableOnly:false,graphId,graphDatasetIds:['synthetic-fit',sourceId],graphPlotIds:[7,11]},
      prismNativeOlsGraphPlan:plan};
    const run=value=>planner.planXYOwnerImport(value,'scatter',imported.importedRows);
    const accepted=run(fixture);
    expect(accepted.batch).toMatchObject({status:'supported',regression:{analysisId,sourceDatasetId:sourceId,observationCount:6}});
    expect(accepted.recomputeRequested).toBe(true);
    expect(accepted.bridges[0].nativeDescriptor.sheet.isCalculated).toBe(false);
    expect(run({...fixture,prismNativeOlsGraphPlan:null}).recomputeRequested).toBe(false);
    for(const bad of [{graphId:'different-graph'},{sourceSheetId:'different-table'},
      {analysisId:'different-analysis'},{observedSourceDatasetIds:['different-Y']},
      {observedPlotIds:[7]},{verifiedFitPlotIds:[11]},{omittedPlotIds:[11]}]){
      const result=run({...fixture,prismNativeOlsGraphPlan:{...plan,...bad}});
      expect(result.batch.status).toBe('unsupported');
      expect(result.recomputeRequested).toBe(false);
    }
    const sibling=JSON.parse(JSON.stringify(definition));
    sibling.id='other-analysis';sibling.nativeDescriptor.uid='other-analysis';
    const conflict={...fixture,prismAnalyses:[sibling,definition]};
    const selected=run(conflict);
    expect(selected.bridges.map(b=>b.analysisId).sort()).toEqual([analysisId,'other-analysis'].sort());
    expect(selected.batch.regression.analysisId).toBe(analysisId);
    expect(selected.recomputeRequested).toBe(true);
    expect(run({...conflict,prismNativeOlsGraphPlan:null}).batch.status).toBe('ambiguous');
    const interpolation=JSON.parse(JSON.stringify(definition));
    interpolation.nativeDescriptor.parameters.content.calc.interpolation=true;
    const core=run({...fixture,prismAnalyses:[interpolation]});
    expect(core.batch).toMatchObject({status:'supported',regression:{
      analysisId,sourceDatasetId:sourceId,observationCount:6,
      coverage:'core-fit-only',deferredNativeOutputs:expect.arrayContaining(['linear-interpolation-report'])
    }});
    expect(core.batch.regression.controls).toEqual(accepted.batch.regression.controls);
    expect(core.recomputeRequested).toBe(true);
    for(const bad of [{interpolation:'true'},{modelComparisonTest:true},{departureFromLinearityTest:true}]){
      const changed=JSON.parse(JSON.stringify(interpolation));
      Object.assign(changed.nativeDescriptor.parameters.content.calc,bad);
      expect(run({...fixture,prismAnalyses:[changed]}).batch.status).toBe('unsupported');
    }
  });

  const ancillaryOlsWitness=process.env.GRAPHITIX_PRISM_OLS_ANCILLARY_FIXTURE;
  privateWitnessTest(test, 'GRAPHITIX_PRISM_OLS_ANCILLARY_FIXTURE', 'file', PRIVATE_WITNESS_REASON)('imports exact OLS graph with ancillary interpolation without importing result cells',async()=>{
    const bytes=fs.readFileSync(ancillaryOlsWitness);
    const graphId='F1B583E5-1846-47FF-945B-1921D48280AE';
    const tableId='C4B219D5-9D40-4B91-8A2D-400DFE28D09A';
    const inventory=await importPrismBuffer(bytes,'ancillary-ols.prism',{}, {inspectPrismOnly:true});
    expect(inventory.prismImportViews.find(view=>view.graphId===graphId)?.prismMeta)
      .toMatchObject({supported:true,component:'scatter'});
    const imported=await importPrismBuffer(bytes,'ancillary-ols.prism',{}, {prismTableId:tableId,prismGraphId:graphId});
    expect(imported.prismNativeOlsGraphPlan).toMatchObject({graphId,analysisId:'9B5C2E3E-6C2F-4F8D-B835-FE7B1476BE2E',
      deferredNativeOutputs:expect.arrayContaining(['linear-interpolation-report'])});
    expect(imported.prismMeta.importLimitations.join(' ')).toMatch(/interpolation.*not recomputed/);
    const plan=window.Shared.prismAnalyses.planXYOwnerImport(imported,'scatter',imported.importedRows);
    expect(plan.batch).toMatchObject({status:'supported',regression:{observationCount:247,coverage:'core-fit-only'}});
    expect(plan.recomputeRequested).toBe(true);
  });

  test('parses inclusive Prism row ranges without accepting invalid spans', () => {
    const parser = window.Shared.tableImport.parsePrismRowSelectors;
    expect(parser('0, 2~3, 3, 4', 5)).toEqual({ rows: [0, 2, 3, 4], invalid: [] });
    expect(parser('4~2, 5, nope, 1~3', 5)).toEqual({
      rows: [1, 2, 3],
      invalid: [
        { token: '4~2', reason: 'invalid-row-range' },
        { token: '5', reason: 'row-out-of-bounds' },
        { token: 'nope', reason: 'invalid-row-selector' }
      ]
    });
    expect(parser('0~4', 5, { maxExpansion: 4 }).invalid)
      .toEqual([{ token: '0~4', reason: 'row-range-too-large' }]);
  });

  test('reads Pie title visibility from the native Pie display flags', async () => {
    const fixtureRoot = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10');
    const hidden = await importPrismBuffer(
      fs.readFileSync(path.join(fixtureRoot, 'controlled', 'pie-chart-import-baseline.prism')),
      'pie-chart-import-baseline.prism'
    );
    const visible = await importPrismBuffer(
      fs.readFileSync(path.join(fixtureRoot, 'saveback', 'pie-title-visible-native.prism')),
      'pie-title-visible-native.prism'
    );

    expect(hidden.prismStyle).toMatchObject({ graphTitleVisible: false });
    expect(visible.prismStyle).toMatchObject({ graphTitleVisible: true });
  });

  test('keeps repeated native dataset inputs as separate plot presentations', () => {
    const presentation = window.Shared.tableImport.buildPrismDatasetPresentation({
      seriesStyles: [
        { dataSetId: 'dataset-a', dataSetIndex: 0, plotObjectId: 'plot-a', symbolVisible: true },
        { dataSetId: 'dataset-a', dataSetIndex: 1, plotObjectId: 'plot-b', symbolVisible: false }
      ],
      seriesPlotTypes: [
        { dataSetId: 'dataset-a', dataSetIndex: 0, xyPresentation: 'individual' },
        { dataSetId: 'dataset-a', dataSetIndex: 1, xyPresentation: 'mean-ci' }
      ]
    }, ['dataset-a', 'dataset-a']);

    expect(presentation.map(item => [item.plotObjectId, item.xyPresentation, item.symbolsVisible]))
      .toEqual([
        ['plot-a', 'individual', true],
        ['plot-b', 'mean-ci', false]
      ]);
  });

  test.each(['prism', 'pzfx'])('imports project information and table notes from %s without mixing them with graph state', async extension => {
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/notes', `individual-baseline-notes.${extension}`));
    const imported = await importPrismBuffer(bytes, `notes.${extension}`);
    const sections = imported.prismProjectNotes;
    expect(sections).toHaveLength(2);
    expect(sections[0]).toMatchObject({ title: 'Project info 1', notes: 'just a test with notes', fields: [
      { name: 'Experiment Date', value: '2026-10-25' },
      { name: 'Experiment ID', value: 'field 1' },
      { name: 'Notebook ID', value: 'field 2' },
      { name: 'Project', value: 'field 3' },
      { name: 'Experimenter', value: 'field 4' },
      { name: 'Protocol', value: 'field 5' }
    ] });
    expect(sections[1]).toMatchObject({ kind: 'table' });
    expect(sections[1].notes).toContain('How the data are organized\nThe three columns');
    expect(window.Shared.projectNotes.formattingLimitations(sections)).toHaveLength(2);
    const plainProjection = sections.map(({ nativeFormattingOmitted, ...section }) => section);
    expect(window.Shared.projectNotes.changed(sections, plainProjection)).toBe(false);
    expect(window.Shared.projectNotes.sameNativeContent(sections, plainProjection)).toBe(true);
    expect(window.Shared.projectNotes.formattingLimitations(plainProjection)).toEqual([]);
    const edited = JSON.parse(JSON.stringify(sections));
    edited[0].notes = 'Edited & safe <text>\nSecond line';
    edited[0].fields[1].value = 'Updated';
    edited[0].fields.push(window.Shared.projectNotes.createField('Custom', 'new value'));
    const mixedEdit = JSON.parse(JSON.stringify(sections));
    mixedEdit[1].notes = 'A table note';
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const shared = window.Shared;
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    const payload = { type: 'box', data: imported.importedRows, config: {
      graphType: imported.prismMeta.graphType, tableFormat: imported.prismMeta.tableFormat
    } };
    const proof = await shared.prismDocument.createSavebackProof(payload, {}, metadata);
    const graphId = imported.prismSourceBinding.graphId;
    const graphBytes = extension === 'prism'
      ? await (await window.JSZip.loadAsync(bytes)).file('graphs/' + graphId + '/data.bin').async('uint8array')
      : shared.pzfxTransport.open(bytes).readGraph(graphId);
    proof.prismGraphBinaryHash = await shared.prismDocument.sha256(graphBytes);
    const preflight = projectNotes => shared.prismWriter.preflight({ sourceBytes: bytes,
      descriptor: { sourceFormat: extension, baselineHash: sourceHash,
        projectNotes, baselineProjectNotes: sections },
      bindings: [{ tab: { id: 'notes-' + extension, ...metadata, payload, layout: {} },
        binding: { ...imported.prismSourceBinding, component: 'box', savebackProof: proof } }]
    });
    const sourceHash = await shared.prismDocument.sha256(bytes);
    for (const edit of [
      section => { section.notes = '\ud800'; },
      section => { section.fields[1].value = '\ud800'; },
      section => { section.fields.push(shared.projectNotes.createField('Custom', '\ud800')); }
    ]) {
      const malformed = JSON.parse(JSON.stringify(sections));
      edit(malformed[0]);
      const rejection = await preflight(malformed);
      expect(rejection).toMatchObject({ available: false, reason: expect.stringMatching(/invalid Unicode/) });
      expect(rejection.candidateBytes).toBeUndefined();
    }
    const blocked = await preflight(mixedEdit);
    expect(blocked).toMatchObject({ available: false, reason: expect.stringMatching(/native note formatting/) });
    expect(blocked.candidateBytes).toBeUndefined();
    const structural = JSON.parse(JSON.stringify(sections));
    const originals = structural[0].fields;
    // Delete one record, move another, and add a same-named field with a
    // fresh identity. Retained records must not inherit the deleted ink.
    const removed = originals.splice(1, 1)[0];
    const moved = originals.pop();
    originals.splice(1, 0, moved);
    originals.push(shared.projectNotes.createField(moved.name, 'New duplicate'));
    const structured = await preflight(structural);
    if (extension === 'prism') {
      expect(structured.available).toBe(true);
      const structuredImport = await importPrismBuffer(structured.candidateBytes, 'structured.' + extension);
      expect(shared.projectNotes.sameNativeContent(structuredImport.prismProjectNotes, structural)).toBe(true);
      const originalZip = await window.JSZip.loadAsync(bytes);
      const exportedZip = await window.JSZip.loadAsync(structured.candidateBytes);
      const member = `info/${sections[0].id}/sheet.json`;
      const original = JSON.parse(await originalZip.file(member).async('string'));
      const exported = JSON.parse(await exportedZip.file(member).async('string'));
      expect(exported.constants.slice(0, -2)).toEqual([0, 5, 2, 3, 4].map(i => original.constants[i]));
      expect(exported.constants.at(-1)).toEqual(original.constants.at(-1));
    } else {
      expect(structured).toMatchObject({ available: false, reason: expect.stringMatching(/restores reserved information fields/) });
      expect(structured.candidateBytes).toBeUndefined();
      for (const edit of [
        fields => fields.splice(1, 1),
        fields => fields[1].name = 'Renamed ID',
        fields => fields.splice(1, 0, fields.pop()),
        fields => fields.push(shared.projectNotes.createField('Protocol', 'Duplicate'))
      ]) {
        const unsafe = JSON.parse(JSON.stringify(sections));
        edit(unsafe[0].fields);
        const rejected = await preflight(unsafe);
        expect(rejected).toMatchObject({ available: false, reason: expect.stringMatching(/reserved information fields|duplicate information-field names/) });
        expect(rejected.candidateBytes).toBeUndefined();
      }
    }
    const invalid = JSON.parse(JSON.stringify(structural));
    invalid[0].fields[1].id = removed.id;
    invalid[0].fields[2].id = removed.id;
    expect(await preflight(invalid)).toMatchObject({ available: false, reason: expect.stringMatching(/identity/) });
    const dateRemoved = JSON.parse(JSON.stringify(sections));
    dateRemoved[0].fields.shift();
    expect(await preflight(dateRemoved)).toMatchObject({ available: false, reason: expect.stringMatching(/Experiment Date/) });
    const legacy = JSON.parse(JSON.stringify(sections));
    for (const section of legacy) for (const field of section.fields) delete field.id;
    const legacyEdit = JSON.parse(JSON.stringify(legacy));
    legacyEdit[0].fields.splice(1, 1);
    const legacyPreflight = projectNotes => shared.prismWriter.preflight({ sourceBytes: bytes,
      descriptor: { sourceFormat: extension, baselineHash: sourceHash, projectNotes, baselineProjectNotes: legacy },
      bindings: [{ tab: { id: 'notes-' + extension, ...metadata, payload, layout: {} },
        binding: { ...imported.prismSourceBinding, component: 'box', savebackProof: proof } }]
    });
    expect(await legacyPreflight(legacyEdit)).toMatchObject({ available: false, reason: expect.stringMatching(/older workspace/) });
    const legacyNote = JSON.parse(JSON.stringify(legacy));
    legacyNote[0].notes = 'Legacy notes only';
    const legacyResult = await legacyPreflight(legacyNote);
    expect(legacyResult.available).toBe(true);
    const permitted = await preflight(edited);
    expect(permitted).toMatchObject({ available: true });
    const verified = await importPrismBuffer(permitted.candidateBytes, 'verified-notes.' + extension);
    expect(shared.projectNotes.sameNativeContent(verified.prismProjectNotes, edited)).toBe(true);
    expect(verified.importedRows).toEqual(imported.importedRows);
    let candidate;
    if (extension === 'prism') {
      const zip = await window.JSZip.loadAsync(bytes);
      await expect(window.Shared.projectNotes.archivePatches(zip, mixedEdit, sections)).rejects.toThrow(/native note formatting/);
      const originalNote = await zip.file(sections[1].id).async('string');
      const infoPath = `info/${sections[0].id}/sheet.json`;
      const originalInfo = JSON.parse(await zip.file(infoPath).async('string'));
      const noteOnly = JSON.parse(JSON.stringify(sections));
      noteOnly[0].notes = 'Notes only';
      const [notePatch] = await shared.projectNotes.archivePatches(zip, noteOnly, sections);
      const noteInfo = JSON.parse(new TextDecoder().decode(notePatch.after));
      expect(noteInfo.constants).toEqual(originalInfo.constants);
      expect(noteInfo.experimentDate).toBe(originalInfo.experimentDate);
      // Unicode scalar positions are proven by the authored rich-note pair.
      // Accents, supplementary characters and combining marks must not be
      // counted as bytes or UTF-16 code units.
      const unicodeNote = JSON.parse(JSON.stringify(sections));
      unicodeNote[0].notes = 'Caf\u00e9 \u03b1 \u{1f9ea} e\u0301';
      const [unicodePatch] = await shared.projectNotes.archivePatches(zip, unicodeNote, sections);
      const unicodeInfo = JSON.parse(new TextDecoder().decode(unicodePatch.after));
      expect(unicodeInfo.notesText).toMatchObject({
        string: unicodeNote[0].notes,
        formatting: [{ ...originalInfo.notesText.formatting[0], range: `0~${Array.from(unicodeNote[0].notes).length - 1}` }]
      });
      const invalidUnicode = JSON.parse(JSON.stringify(sections));
      invalidUnicode[0].notes = '\ud800';
      await expect(shared.projectNotes.archivePatches(zip, invalidUnicode, sections)).rejects.toThrow(/invalid Unicode/);
      const fieldOnly = JSON.parse(JSON.stringify(sections));
      fieldOnly[0].fields[1].value = 'Changed field';
      const [fieldPatch] = await shared.projectNotes.archivePatches(zip, fieldOnly, sections);
      const fieldInfo = JSON.parse(new TextDecoder().decode(fieldPatch.after));
      expect(fieldInfo.constants.slice(sections[0].fields.length)).toEqual(originalInfo.constants.slice(sections[0].fields.length));
      expect(fieldInfo.constants[0]).toEqual(originalInfo.constants[0]);
      const patches = await window.Shared.projectNotes.archivePatches(zip, edited, sections);
      expect(patches.map(patch => patch.name)).toEqual([infoPath]);
      for (const patch of patches) zip.file(patch.name, Buffer.from(patch.after));
      const newInfo = JSON.parse(await zip.file(infoPath).async('string'));
      expect(newInfo.notesText.formatting).toEqual([{ ...originalInfo.notesText.formatting[0], range: `0~${edited[0].notes.length - 1}` }]);
      expect(newInfo.constants[1].value.formatting).toEqual([{ ...originalInfo.constants[1].value.formatting[0], range: '0~6' }]);
      expect(await zip.file(sections[1].id).async('string')).toBe(originalNote);
      candidate = await zip.generateAsync({ type: 'uint8array' });
    } else {
      const transport = require('../../js/shared/pzfxTransport.js').open(bytes);
      expect(() => window.Shared.projectNotes.writeXml(transport, mixedEdit, sections)).toThrow(/native note formatting/);
      const oldNote = transport.doc.getElementsByTagNameNS('*', 'FloatingNote')[0];
      const oldMarkup = transport.markup(oldNote);
      const oldFont = transport.doc.getElementsByTagNameNS('*', 'Notes')[0].getElementsByTagNameNS('*', 'Font')[0];
      window.Shared.projectNotes.writeXml(transport, edited, sections);
      candidate = transport.render();
      const output = require('../../js/shared/pzfxTransport.js').open(candidate);
      expect(output.markup(output.doc.getElementsByTagNameNS('*', 'FloatingNote')[0])).toBe(oldMarkup);
      const font = output.doc.getElementsByTagNameNS('*', 'Notes')[0].getElementsByTagNameNS('*', 'Font')[0];
      expect(font.getAttribute('Face')).toBe(oldFont.getAttribute('Face'));
      expect(font.getAttribute('Color')).toBe(oldFont.getAttribute('Color'));
    }
    const reopened = await importPrismBuffer(candidate, `notes.${extension}`);
    expect(shared.projectNotes.sameNativeContent(reopened.prismProjectNotes, edited)).toBe(true);
    expect(reopened.importedRows).toEqual(imported.importedRows);
  });

  test('maps modern native cells with dataset, replicate, physical column and CENSORED flags', async () => {
    const fixtureName = 'survival-line-1pt-20261026.prism';
    const source = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx', fixtureName));
    const zip = await window.JSZip.loadAsync(source);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const sheetId = documentModel.sheets.data[0];
    const sheetPath = `data/sheets/${sheetId}/sheet.json`;
    const sheet = JSON.parse(await zip.file(sheetPath).async('string'));
    const datasetId = sheet.table.dataSets[0];
    const datasetPath = `data/sets/${datasetId}.json`;
    const dataset = JSON.parse(await zip.file(datasetPath).async('string'));
    dataset.replicates[0].commonAttributes = ['SECTION_TITLE'];
    dataset.replicates[0].cellAttributes = [
      { rows: '0', attributes: ['censored'] },
      { rows: '1', attributes: ['excluded'] }
    ];
    zip.file(datasetPath, JSON.stringify(dataset));
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const imported = await importPrismBuffer(bytes, fixtureName, {}, {  });
    const map = imported.prismSourceBinding.sourceCellMap;
    const cells = map.sourceCells.flat().filter(Boolean);
    expect(map.sourceColumns.some(column => column?.role === 'y')).toBe(true);
    expect(cells.every(cell => cell.tableUid && cell.datasetUid
      && Number.isSafeInteger(cell.physicalColumn))).toBe(true);
    const censored = cells.filter(cell => cell.flags.includes('CENSORED'));
    expect(censored.length).toBeGreaterThan(0);
    expect(censored.every(cell => Number.isSafeInteger(cell.row)
      && cell.provenance.source === 'modern.dataset')).toBe(true);
    const excluded = cells.filter(cell => cell.flags.includes('EXCLUDED'));
    expect(excluded.length).toBeGreaterThan(0);
    expect(excluded.every(cell => Number.isSafeInteger(cell.row)
      && cell.provenance.source === 'modern.dataset')).toBe(true);
    const datasetCells = cells.filter(cell => cell.datasetUid === datasetId
      && cell.subcolumnIndex === 0 && Number.isSafeInteger(cell.row));
    expect(datasetCells.length).toBeGreaterThan(0);
    expect(datasetCells.every(cell => cell.flags.includes('SECTION_TITLE'))).toBe(true);
    expect(censored[0]).toHaveProperty('unit', null);
  });

  test('preserves physical replicate exclusion identity for compressed native metadata', async () => {
    const name = 'grouped-individual-2-bar-bidirectional.prism';
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
    const zip = await window.JSZip.loadAsync(bytes);
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const sheet = JSON.parse(await zip.file(`data/sheets/${document.sheets.data[0]}/sheet.json`).async('string'));
    const datasetId = sheet.table.dataSets[0];
    const datasetPath = `data/sets/${datasetId}.json`;
    const dataset = JSON.parse(await zip.file(datasetPath).async('string'));
    const read = window.Shared.prismSourceModel.readReplicateMetadata;
    const [first, second, third] = read(dataset, 3);
    const excluded = { ...first, cellAttributes: [{ rows: '0', attributes: ['EXCLUDED'] }] };
    const included = { ...third, cellAttributes: [] };
    const explicit = [excluded, excluded, included];
    expect(second).toBeTruthy();
    delete dataset['replicate ranges'];
    dataset.replicates = explicit;
    zip.file(datasetPath, JSON.stringify(dataset));
    const plain = await importPrismBuffer(await zip.generateAsync({ type: 'uint8array' }), name);
    delete dataset.replicates;
    dataset['replicate ranges'] = [{ range: '0~1', replicate: excluded }, { range: '2', replicate: included }];
    zip.file(datasetPath, JSON.stringify(dataset));
    const compressed = await importPrismBuffer(await zip.generateAsync({ type: 'uint8array' }), name);
    expect(compressed.importedRows).toEqual(plain.importedRows);
    expect(compressed.prismExclusions).toEqual(plain.prismExclusions);
    const cells = compressed.prismSourceBinding.sourceCellMap.sourceCells.flat().filter(cell =>
      cell?.datasetUid === datasetId && cell.row === 0);
    expect(cells.map(cell => [cell.subcolumnIndex, cell.flags.includes('EXCLUDED')]).sort())
      .toEqual([[0, true], [1, true], [2, false]]);
  });

  test('rejects ambiguous compressed replicate coverage without copying flags across slots', () => {
    const read = window.Shared.prismSourceModel.readReplicateMetadata;
    const replicate = { cellAttributes: [{ rows: '0', attributes: ['EXCLUDED'] }] };
    expect(read({ replicates: [replicate] }, 2)).toEqual([replicate, null]);
    for (const ranges of [
      [{ range: '0~1', replicate }, { range: '1', replicate }],
      [{ range: '0', replicate }],
      [{ range: '0~2', replicate }]
    ]) expect(() => read({ 'replicate ranges': ranges }, 2)).toThrow(/Prism replicate range/);
    expect(() => read({ replicates: [replicate], 'replicate ranges': [] }, 1)).toThrow(/conflicting encodings/);
  });

  test('maps PZFX cell flags without changing the source value', async () => {
    const fixtureName = 'donut.pzfx';
    const source = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/parts-of-whole', fixtureName));
    const xml = new TextDecoder().decode(source).replace('<d>23</d>', '<d Excluded="1">23</d>');
    const imported = await importPrismBuffer(Buffer.from(xml), fixtureName, {}, {
      suppressPrismBatch: true
    });
    const map = imported.prismSourceBinding.sourceCellMap;
    const excluded = map.sourceCells.flat().filter(cell => cell?.flags.includes('EXCLUDED'));
    expect(excluded).toHaveLength(1);
    expect(excluded[0]).toMatchObject({ transport: 'pzfx', unit: null,
      provenance: { source: 'pzfx.xml' } });
    expect(imported.importedRows.flat()).toContain('23');
  });

  test('preserves manual Prism axis bounds when tick metadata is automatic', () => {
    const resolved = window.Shared.tableImport.resolvePrismAxisStyle({
      axisRanges: {
        x: { min: 1, max: 10, manual: true, majorTickInterval: null, tickStart: null }
      },
      axisScales: { x: { type: 'linear', base: 10 } }
    });

    expect(resolved.ranges.x).toMatchObject({ min: 1, max: 10 });
    expect(resolved.ranges.x.tickInterval).toBeNull();
    expect(resolved.ranges.x.tickStart).toBeNull();

    const invalid = window.Shared.tableImport.resolvePrismAxisStyle({
      axisRanges: { x: { min: '   ', max: 10, manual: true } }
    });
    expect(invalid.ranges.x).toBeUndefined();
  });

  test('keeps native elapsed-time bounds and ticks when X projects to numeric hours', () => {
    const style = {
      axisRanges: { x: { min: 6, max: 36, manual: true, majorTickInterval: 3, tickStart: 9 } },
      axisScales: { primaryY: { type: 'linear' } }
    };
    const coordinate = { kind: 'elapsed-time', viewStorage: 'numeric-hours' };
    expect(window.Shared.tableImport.resolvePrismAxisStyle(style, coordinate).ranges.x)
      .toEqual({ min: 6, max: 36, tickInterval: 3, tickStart: 9 });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(style).ranges.x).toBeUndefined();
  });

  test.each([
    ['individual-baseline-flipped.prism', 'strip'],
    ['individual-baseline-bar-flipped.prism', 'bar'],
    ['individual-baseline-box-flipped.prism', 'box'],
    ['individual-baseline-violin-flipped.prism', 'violin']
  ])('imports flipped Column %s as its native graph type and orientation', async (fixtureName, graphType) => {
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', fixtureName));
    const imported = await importPrismBuffer(bytes, fixtureName);
    expect(imported.prismMeta).toMatchObject({ component: 'box', kind: 'column', graphType, flipAxes: true });
    if (graphType === 'strip') expect(imported.prismStyle.columnSummary).toBe('median-point');
  });

  test('imports a flipped PZFX Column graph with its native orientation', async () => {
    const fixtureName = 'individual-baseline-flipped.pzfx';
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx', fixtureName));
    const imported = await importPrismBuffer(bytes, fixtureName);
    expect(imported.prismMeta).toMatchObject({ component: 'box', kind: 'column', graphType: 'strip', flipAxes: true });
    expect(imported.prismStyle.columnSummary).toBe('median-point');
  });

  test.each([
    ['prism', 'mean-sd'], ['prism', 'none'],
    ['pzfx', 'mean-ci'], ['pzfx', 'geo-mean-gsd'], ['pzfx', 'median-iqr'], ['pzfx', 'none'],
    ['prism', 'mean-ci', true], ['prism', 'geo-mean-ci', true], ['prism', 'none', true],
    ['pzfx', 'mean-ci', true], ['pzfx', 'geo-mean-ci', true], ['pzfx', 'none', true]
  ])('exports an ordinary Column individual summary to %s (%s, flipped=%s)', async (format, summary, flipped = false) => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    require('../../js/shared/stats.js');
    const filename = `individual-baseline${flipped ? '-flipped' : ''}.${format}`;
    const fixtureDirectory = flipped && format === 'prism' ? 'controlled' : 'matched-pzfx';
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10', fixtureDirectory, filename));
    const imported = await importPrismBuffer(bytes, filename);
    const { prismBinary, prismDocument, prismWriter, pzfxTransport } = window.Shared;
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    const baseline = { type: 'box', data: imported.importedRows, config: {
      graphType: 'strip', flipAxes: flipped, individualSummary: imported.prismStyle.columnSummary, stats: { ciLevel: 0.95 }
    } };
    expect(baseline.config.individualSummary).toBe('median-point');
    const proof = await prismDocument.createSavebackProof(baseline, {}, metadata);
    const graphId = imported.prismSourceBinding.graphId;
    const readGraph = async source => format === 'pzfx' ? pzfxTransport.open(source).readGraph(graphId)
      : (await JSZip.loadAsync(source)).file(`graphs/${graphId}/data.bin`).async('uint8array');
    const originalGraph = prismBinary.parseOuter(await readGraph(bytes));
    proof.prismGraphBinaryHash = await prismDocument.sha256(originalGraph.bytes);
    const binding = { ...imported.prismSourceBinding, component: 'box', savebackProof: proof };
    const tab = { id: 'column-summary', ...metadata, layout: {}, payload: {
      ...baseline, config: { ...baseline.config, individualSummary: summary }
    } };
    const result = await prismWriter.preflight({ sourceBytes: bytes,
      descriptor: { sourceFormat: format, baselineHash: await prismDocument.sha256(bytes),
        projectNotes: imported.prismProjectNotes, baselineProjectNotes: imported.prismProjectNotes },
      bindings: [{ tab, binding }]
    });
    expect(result).toMatchObject({ available: true });
    const reopened = await importPrismBuffer(result.candidateBytes, filename);
    expect(reopened.prismStyle.columnSummary).toBe(summary);
    expect(reopened.importedRows).toEqual(imported.importedRows);
    expect(reopened.prismMeta.flipAxes === true).toBe(flipped);
    const candidateGraph = prismBinary.parseOuter(await readGraph(result.candidateBytes));
    expect(prismBinary.extractAxisScales(candidateGraph)).toEqual(prismBinary.extractAxisScales(originalGraph));
    expect(prismBinary.extractAxisRanges(candidateGraph)).toEqual(prismBinary.extractAxisRanges(originalGraph));
    const readExtents = outer => {
      const view = new DataView(outer.bytes.buffer, outer.bytes.byteOffset, outer.bytes.byteLength);
      return outer.records.filter(record => record.type === 0x0017 && record.size === 60)
        .map(record => [view.getFloat64(record.start, true), view.getFloat64(record.start + 8, true)]);
    };
    const before = readExtents(originalGraph), after = readExtents(candidateGraph);
    expect(after[flipped ? 1 : 0]).toEqual(before[flipped ? 1 : 0]);
    expect(after[2]).toEqual(before[2]);
    expect(prismBinary.extractSeriesPlotModes(candidateGraph).every(mode =>
      Boolean(mode.drawFlagsWord & 0x8000) === flipped)).toBe(true);
  });

  test.each([10, 2])('keeps Column log%s range coordinates separate from summary extents', async base => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/stats.js');
    const filename = 'individual-baseline.prism';
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx', filename));
    const imported = await importPrismBuffer(bytes, filename);
    const zip = await window.JSZip.loadAsync(bytes);
    const raw = await zip.file(`graphs/${imported.prismSourceBinding.graphId}/data.bin`).async('uint8array');
    const { prismBinary: reader, prismCodec: codec } = window.Shared;
    const edits = [
      { path: '/payload/config/logScale', baseline: false, value: true },
      ...(base === 2 ? [{ path: '/payload/config/logBase', baseline: '10', value: '2' }] : [])
    ];
    // Construct an axis profile using the already verified numeric codec;
    // authentic native reference files are used by the separate oracle run.
    const automatic = codec.patchAxisNumericFields(raw, edits, { component: 'box' }).after;
    const manual = codec.patchAxisNumericFields(automatic, [
      { path: '/payload/config/yMin', baseline: null, value: 2 },
      { path: '/payload/config/yMax', baseline: null, value: 6 }
    ], { component: 'box' }).after;
    const options = { sourceFormat: 'prism', component: 'box', tableFormat: 'column',
      dataFormat: 'y_single', graphType: 'strip', seriesIndices: [0, 1, 2],
      columnPresentation: { data: imported.importedRows, config: { stats: { ciLevel: 0.95 } } } };
    const field = '/payload/config/individualSummary';
    const change = { path: field, baseline: 'median-point', value: 'mean-ci' };
    const extent = outer => {
      const record = outer.records.filter(item => item.type === 0x0017 && item.size === 60)[1];
      const view = new DataView(outer.bytes.buffer, outer.bytes.byteOffset, outer.bytes.byteLength);
      return [view.getFloat64(record.start, true), view.getFloat64(record.start + 8, true)];
    };
    for (const [source, isManual] of [[automatic, false], [manual, true]]) {
      const original = reader.parseOuter(source);
      const ranges = reader.extractAxisRanges(original);
      expect(ranges.primaryY.manual).toBe(isManual);
      expect(reader.extractAxisScales(original).primaryY).toMatchObject({ type: 'log', base });
      const result = codec.patchGraphStyleFields(source, [change], options).after;
      const after = reader.parseOuter(result);
      expect(reader.extractAxisRanges(after)).toEqual(ranges);
      expect(reader.extractAxisScales(after)).toEqual(reader.extractAxisScales(original));
      expect(codec.readGraphStyleBaseline(result, field, options)).toEqual({ found: true, value: 'mean-ci' });
      expect(extent(after)[0]).toBeCloseTo(2.3);
      expect(extent(after)[1]).toBeCloseTo(8.1887426478);
    }
    const enlarged = imported.importedRows.map(row => [...row]);
    enlarged[1][0] = 1000;
    const expanded = codec.patchGraphStyleFields(automatic, [
      { ...change, value: 'none' }
    ], { ...options, columnPresentation: { ...options.columnPresentation, data: enlarged } }).after;
    const expandedGraph = reader.parseOuter(expanded);
    expect(extent(expandedGraph)[1]).toBe(1000);
    expect(reader.extractAxisRanges(expandedGraph)).toEqual(reader.extractAxisRanges(reader.parseOuter(automatic)));
    expect(codec.readGraphStyleBaseline(expanded, field, options)).toEqual({ found: true, value: 'none' });
  });

  test.each([
    ['individual-baseline-flipped.pzfx', true, false],
    ['individual-baseline.pzfx', false, true]
  ])('saves %s Column orientation back to its original template', async (fixtureName, initialFlip, targetFlip) => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx', fixtureName));
    const imported = await importPrismBuffer(bytes, fixtureName);
    const metadata = {
      title: imported.prismStyle.title,
      type: 'box',
      uiState: null
    };
    const baselinePayload = {
      type: 'box',
      data: imported.importedRows,
      config: { graphType: 'strip', flipAxes: initialFlip }
    };
    const proof = await window.Shared.prismDocument.createSavebackProof(baselinePayload, {}, metadata);
    const sourceProject = window.Shared.pzfxTransport.open(bytes);
    proof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(
      sourceProject.readGraph(imported.prismSourceBinding.graphId)
    );
    const binding = {
      ...imported.prismSourceBinding,
      component: 'box',
      savebackProof: proof
    };
    const tab = {
      id: 'pzfx-orientation',
      title: metadata.title,
      type: 'box',
      payload: { ...baselinePayload, config: { graphType: 'strip', flipAxes: targetFlip } },
      layout: {},
      uiState: null
    };
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: bytes,
      descriptor: {
        sourceFormat: 'pzfx',
        baselineHash: await window.Shared.prismDocument.sha256(bytes),
        projectNotes: imported.prismProjectNotes,
        baselineProjectNotes: imported.prismProjectNotes
      },
      bindings: [{ tab, binding }]
    });
    expect(result.available).toBe(true);
    const project = window.Shared.pzfxTransport.open(result.candidateBytes);
    const graph = project.readGraph(binding.graphId);
    const info = await window.Shared.prismBinary.inspect(graph, data => window.pako.inflate(data));
    expect(info).toMatchObject({ columnGraphType: 'strip', columnFlipAxes: targetFlip });
  });

  test.each([
    ['grouped-bar.prism', 'prism-binary/v10/controlled', 'bar'],
    ['grouped-individual.prism', 'prism-binary/v10/controlled', 'strip'],
    ['grouped-bar.pzfx', 'prism-binary/v10/matched-pzfx', 'bar'],
    ['grouped-individual.pzfx', 'prism-binary/v10/matched-pzfx', 'strip']
  ])('imports grouped %s as native %s graph', async (fixtureName, fixtureDirectory, graphType) => {
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures', fixtureDirectory, fixtureName));
    const imported = await importPrismBuffer(bytes, fixtureName);
    expect(imported.prismMeta).toMatchObject({ component: 'box', kind: 'column', graphType });
    expect(imported.prismMeta.tableFormat).toBe('grouped');
  });

  test.each(['strip', 'box'])('projects typed categorical %s graphs from grouped storage without replacing raw replicates', async graphType => {
    const { makeCategoricalRowsFixture } = require('../../test-support/prismCategoricalRowsFixture');
    const bytes = await makeCategoricalRowsFixture({ graphType });
    const imported = await importPrismBuffer(bytes, 'synthetic-categorical-rows.prism');
    expect(imported.prismMeta).toMatchObject({ component: 'box', graphType,
      tableType: 'grouped', tableFormat: 'single', adapter: 'box-categorical-rows' });
    const presentation = imported.prismMeta.prismGraphPresentation;
    const raw = imported.importedRows;
    const before = JSON.stringify(raw);
    const projected = window.Shared.tableImport.projectPrismCategoricalAnalysis({ data: raw }, presentation);
    expect(projected.colCount).toBe(imported.prismMeta.seriesCount);
    expect(projected.data).toHaveLength(raw.length);
    presentation.seriesColumns.forEach((columns, index) => {
      const numbers = columns.map(col => raw[1][col]).filter(value => value !== '' && value != null).map(Number);
      expect(projected.data[1][index]).toBeCloseTo(numbers.reduce((sum, value) => sum + value, 0) / numbers.length, 12);
    });
    const excluded = window.Shared.tableImport.projectPrismCategoricalAnalysis({ data: raw,
      excluded: { rows: [1] } }, presentation);
    expect(excluded.data[1]).toEqual(Array(projected.colCount).fill(null));
    expect(JSON.stringify(raw)).toBe(before);
    expect(imported.prismStyle.connectRows).toBe(graphType === 'strip');
    if(graphType === 'box') expect(imported.prismStyle.whiskerRule).toBe('range');
  });

  test('matched bars require the style bit and matching color records even when drawing flags are unchanged', async () => {
    const { makeCategoricalRowsFixture } = require('../../test-support/prismCategoricalRowsFixture');
    const imported = await importPrismBuffer(await makeCategoricalRowsFixture({ matchedBars: true }), 'paired-bars.prism');
    expect(imported.prismMeta).toMatchObject({ component: 'box', graphType: 'bar' });
    expect(imported.prismStyle).toMatchObject({ barSummary: 'mean-point', connectRows: true });
    const conflicting = await importPrismBuffer(
      await makeCategoricalRowsFixture({ matchedBars: true, conflictingBarColor: true }),
      'paired-bars-conflicting.prism', {}, { inspectPrismOnly: true });
    expect(conflicting.prismImportViews.some(view => view.graphId && view.prismMeta.supported)).toBe(false);
  });

  test('decodes Tukey whiskers independently of table shape and summary flags', async () => {
    const { makeCategoricalRowsFixture } = require('../../test-support/prismCategoricalRowsFixture');
    const imported = await importPrismBuffer(await makeCategoricalRowsFixture({ graphType: 'box', whiskerRule: 'iqr15' }), 'synthetic-tukey.prism');
    expect(imported.prismStyle.whiskerRule).toBe('iqr15');
    expect(imported.prismMeta.pointMode).toBe('outliers');
  });

  test('admits a verified uniform percentile whisker rule without substituting Tukey', async () => {
    const { makeCategoricalRowsFixture } = require('../../test-support/prismCategoricalRowsFixture');
    const imported = await importPrismBuffer(await makeCategoricalRowsFixture({ graphType: 'box', whiskerRule: 'percentile10-90' }), 'synthetic-percentile.prism');
    expect(imported.prismMeta).toMatchObject({ component: 'box', graphType: 'box', pointMode: 'outliers' });
    expect(imported.prismStyle.whiskerRule).toBe('percentile10-90');
  });

  test.each([
    ['range', 2, 'percentile10-90', 'outliers'],
    ['percentile10-90', 0, 'range', 'none'],
    ['percentile10-90', 1, 'iqr15', 'outliers'],
    ['percentile10-90', 6, 'range', 'overlay']
  ])('uses the active Box selector over retained %s fields (selector %i)', async (whiskerRule, boxSelector, rule, pointMode) => {
    const { makeCategoricalRowsFixture } = require('../../test-support/prismCategoricalRowsFixture');
    const imported = await importPrismBuffer(await makeCategoricalRowsFixture({ graphType: 'box', whiskerRule, boxSelector }),
      'synthetic-retained-whiskers.prism');
    expect(imported.prismStyle.whiskerRule).toBe(rule);
    expect(imported.prismMeta.pointMode).toBe(pointMode);
  });

  test.each([{ whiskerRule: 'percentile10-90', mixedWhiskers: true },
    { whiskerRule: 'range', mismatchedWhiskerMirror: true }, { boxSelector: 3 }, { boxSelector: 4 },
    { boxSelector: 5 }, { boxSelector: 255 }])('rejects mixed or unverified Box selectors: %j', async options => {
    const { makeCategoricalRowsFixture } = require('../../test-support/prismCategoricalRowsFixture');
    const imported = await importPrismBuffer(await makeCategoricalRowsFixture({ graphType: 'box', ...options }),
      'synthetic-incompatible-whiskers.prism', {}, { inspectPrismOnly: true });
    expect(imported.prismImportViews.some(view => view.prismMeta?.supported === false)).toBe(true);
    expect(imported.prismNativeTableViews.length).toBeGreaterThan(0);
  });

  test('a summary mode alone never promotes an unknown native family to Box', async () => {
    const { makeCategoricalRowsFixture } = require('../../test-support/prismCategoricalRowsFixture');
    const imported = await importPrismBuffer(await makeCategoricalRowsFixture({ knownSignature: false }),
      'synthetic-unknown-family.prism', {}, { inspectPrismOnly: true });
    expect(imported.prismMeta.graphType).not.toBe('box');
    expect(imported.prismImportViews.some(view => view.prismMeta?.supported === false)).toBe(true);
    expect(imported.prismNativeTableViews.length).toBeGreaterThan(0);
  });

  test.each(['prism', 'pzfx'])('imports each replicated grouped graph in %s from its own presentation', async extension => {
    for (const suffix of ['', '-individual', '-individual-bar-upper-only']) {
      const name = `C&RwKingFisher_Fig2${suffix}.${extension}`;
      const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
      const index = await importPrismBuffer(bytes, name);
      for (const title of ['H3K27me3', 'H3K4me3']) {
        const table = index.prismTables.find(item => item.title === title);
        const view = index.prismImportViews.find(item => item.tableId === table.id);
        const imported = await importPrismBuffer(bytes, name, {}, {
          prismTableId: table.id, prismGraphId: view.graphId,
          suppressPrismBatch: true
        });
        expect(imported.prismMeta).toMatchObject({ tableFormat: 'grouped',
          graphType: suffix === '-individual' && title === 'H3K4me3' ? 'strip' : 'bar' });
      }
    }
  });

  test.each(['prism', 'pzfx'])('imports grouped replicated bar and individual presentations in %s', async extension => {
    for (const [suffix, graphType, errorMode] of [['', 'strip', null], ['-bar-upper', 'bar', 'upper'],
      ['-bar-bidirectional', 'bar', 'both']]) {
      const name = `grouped-individual-2${suffix}.${extension}`;
      const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
      const imported = await importPrismBuffer(bytes, name);
      expect(imported.prismMeta).toMatchObject({ tableFormat: 'grouped', graphType });
      expect(imported.prismStyle.barErrorMode).toBe(errorMode);
      expect(imported.prismStyle.barSummary).toBe(graphType === 'bar' ? 'mean-sd' : null);
    }
  });

  test('uses the same physical row-title heading across authentic grouped transports', async () => {
    const dir = path.join(__dirname, '../fixtures/prism-binary/v10/controlled');
    const stem = 'grouped-individual-2-bar-bidirectional';
    const modernBytes = fs.readFileSync(path.join(dir, stem + '.prism'));
    const legacyText = fs.readFileSync(path.join(dir, stem + '.pzfx'), 'utf8');
    const zip = await window.JSZip.loadAsync(modernBytes);
    const doc = JSON.parse(await zip.file('document.json').async('string'));
    const sheet = JSON.parse(await zip.file(`data/sheets/${doc.sheets.data[0]}/sheet.json`).async('string'));
    const member = `data/sets/${sheet.table.rowTitlesDataSet}.json`;
    const dataset = JSON.parse(await zip.file(member).async('string'));
    expect(dataset.title ?? '').toBe('');
    const rowTitles = /<RowTitlesColumn\b[^>]*>[\s\S]*?<\/RowTitlesColumn>/g;
    const matches = legacyText.match(rowTitles);
    expect(matches).toHaveLength(1);
    expect(matches[0]).not.toMatch(/<Title\b/);
    const compare = async (modern, legacy, label) => {
      const first = await importPrismBuffer(modern, stem + '.prism');
      const second = await importPrismBuffer(Buffer.from(legacy, 'utf8'), stem + '.pzfx');
      expect(first.prismSourceTable.sourceColumns[0].role).toBe('row-title');
      expect(second.prismSourceTable.sourceColumns[0].role).toBe('row-title');
      expect(first.prismSourceTable.data[0][0]).toBe(label);
      expect(second.prismSourceTable.data).toEqual(first.prismSourceTable.data);
      expect(second.importedRows).toEqual(first.importedRows);
      return first;
    };
    const original = await compare(modernBytes, legacyText, 'Category');
    dataset.title = 'Custom category';
    zip.file(member, JSON.stringify(dataset));
    const withTitle = legacyText.replace(rowTitles, value =>
      value.replace(/^(<RowTitlesColumn\b[^>]*>)/, '$1<Title>Custom category</Title>'));
    const renamed = await compare(await zip.generateAsync({ type: 'uint8array' }), withTitle, 'Custom category');
    expect(renamed.importedRows).toEqual(original.importedRows);
    expect(renamed.prismSourceTable.data.slice(1)).toEqual(original.prismSourceTable.data.slice(1));
  });

  test('admits only the witnessed grouped median-summary draw flag profile', async () => {
    const name = 'grouped-individual-2-bar-bidirectional.prism';
    const source = fs.readFileSync(path.join(__dirname,
      '../fixtures/prism-binary/v10/controlled', name));
    const zip = await window.JSZip.loadAsync(source);
    const manifest = JSON.parse(await zip.file('document.json').async('string'));
    const member = `graphs/${manifest.sheets.graphs[0]}/data.bin`;
    const baseline = await zip.file(member).async('uint8array');
    const baselineOuter = window.Shared.prismBinary.parseOuter(baseline);
    const plots = baselineOuter.records.filter(record => record.type === 0x8028);
    const styles = baselineOuter.records.filter(record => record.type === 0x009c && record.size === 313);
    expect(plots).toHaveLength(2);
    expect(styles).toHaveLength(2);

    for(const [presentationCode, errorCode, barSummary] of [
      [5, 3, 'median-iqr'], [5, 4, 'median-range'], [5, 7, 'median-ci'], [3, 0, null]
    ]){
      const candidate = baseline.slice();
      const view = new DataView(candidate.buffer, candidate.byteOffset, candidate.byteLength);
      for(const plot of plots){
        view.setUint16(plot.start + 12, errorCode, true);
        view.setUint16(plot.start + 58, 0x040e, true);
        view.setUint16(plot.start + 110, presentationCode, true);
      }
      const parsed = window.Shared.prismBinary.parseOuter(candidate);
      expect(window.Shared.prismBinary.extractColumnGraphPresentation(parsed)).toMatchObject({
        graphType: 'bar', flipAxes: false, groupLayout: 'interleaved'
      });
      expect(window.Shared.prismBinary.extractSeriesPlotModes(parsed).map(mode => mode.barSummary))
        .toEqual([barSummary, barSummary]);
    }

    const unsupportedFlag = baseline.slice();
    let view = new DataView(unsupportedFlag.buffer, unsupportedFlag.byteOffset, unsupportedFlag.byteLength);
    for(const plot of plots) view.setUint16(plot.start + 58, 0x040f, true);
    expect(window.Shared.prismBinary.extractColumnGraphPresentation(
      window.Shared.prismBinary.parseOuter(unsupportedFlag))).toBeNull();

    const wrongDirection = baseline.slice();
    view = new DataView(wrongDirection.buffer, wrongDirection.byteOffset, wrongDirection.byteLength);
    for(const plot of plots){
      view.setUint16(plot.start + 58, 0x040e, true);
      view.setUint16(plot.start + 8, 0, true);
    }
    expect(window.Shared.prismBinary.extractColumnGraphPresentation(
      window.Shared.prismBinary.parseOuter(wrongDirection))).toBeNull();

    const mixedBody = baseline.slice();
    view = new DataView(mixedBody.buffer, mixedBody.byteOffset, mixedBody.byteLength);
    for(const plot of plots){
      view.setUint16(plot.start + 58, 0x040e, true);
      view.setUint16(plot.start + 12, 7, true);
    }
    mixedBody[styles[1].start + 67] = 3;
    mixedBody[styles[1].start + 297] = 3;
    expect(window.Shared.prismBinary.extractColumnGraphPresentation(
      window.Shared.prismBinary.parseOuter(mixedBody))).toBeNull();
  });

  test.each(['prism', 'pzfx'].flatMap(sourceFormat =>
    ['column', 'grouped'].map(family => [family, sourceFormat])
  ))('decodes native center-only bar summaries without substituting arithmetic means: %s %s',
    async (family, sourceFormat) => {
      const { makeCenterOnlyBarFixture } = require('../../test-support/prismColumnBarFixture');
      for(const metric of ['mean-point', 'median-point', 'geo-mean']){
        const { name, bytes, original } = await makeCenterOnlyBarFixture({ family, sourceFormat, metric });
        const baseline = await importPrismBuffer(original, name);
        const imported = await importPrismBuffer(bytes, name);
        expect(imported.prismMeta).toMatchObject({
          tableFormat: family === 'grouped' ? 'grouped' : 'single', graphType: 'bar'
        });
        expect(imported.prismStyle.barSummary).toBe(metric);
        expect(imported.prismGraphBinary.columnPointMode).toBe('none');
        expect(imported.prismStyle.barErrorMode).toBe(family === 'grouped' ? 'both' : 'upper');
        expect(imported.prismStyle.seriesPlotTypes).toHaveLength(family === 'grouped' ? 2 : 3);
        expect(imported.prismStyle.seriesPlotTypes.every(mode => mode.barSummary === metric)).toBe(true);
        expect(imported.importedRows).toEqual(baseline.importedRows);
        expect(imported.prismSourceTable.data).toEqual(baseline.prismSourceTable.data);
      }
      // A mixture of arithmetic and geometric centers is not a uniform
      // ordinary summary, even though neither series has error bars.
      const mixed = await makeCenterOnlyBarFixture({ family, sourceFormat, metric: 'mean-point', mixed: true });
      const imported = await importPrismBuffer(mixed.bytes, mixed.name);
      expect(imported.prismStyle.barSummary).toBeNull();
      expect(imported.prismMeta.importLimitations.some(message => message.includes('native center'))).toBe(true);
    });

  test.each([
    ['individual-baseline-bar.prism', 'controlled'],
    ['individual-baseline-bar-plus-individual-value-overlay.prism', 'controlled'],
    ['individual-baseline-bar-flipped.prism', 'controlled'],
    ['grouped-individual-2-bar-upper.prism', 'controlled'],
    ['grouped-individual-2-bar-bidirectional.prism', 'controlled']
  ])('projects the verified SEM plot encoding into the ordinary bar summary: %s', async (name, folder) => {
    // Public controlled SD fixtures, modified only at the two metric fields
    // observed in authentic OFT and NMDAR SEM files. This is a decoder
    // regression probe, not an independently authored native write witness.
    const source = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10', folder, name));
    const zip = await window.JSZip.loadAsync(source);
    const manifest = JSON.parse(await zip.file('document.json').async('string'));
    const member = `graphs/${manifest.sheets.graphs[0]}/data.bin`;
    const bytes = await zip.file(member).async('uint8array');
    const binary = window.Shared.prismBinary;
    const outer = binary.parseOuter(bytes);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const plots = outer.records.filter(record => record.type === 0x8028);
    const presentation = outer.records.find(record => record.type === 0x009e && record.size === 142);
    expect(binary.extractSeriesPlotModes(outer).every(mode => mode.barSummary === 'mean-sd')).toBe(true);
    plots.forEach(record => view.setUint16(record.start + 12, 2, true));
    bytes[presentation.start + 12] = 134;
    zip.file(member, bytes);
    const imported = await importPrismBuffer(await zip.generateAsync({ type: 'uint8array' }), name);
    expect(imported.prismStyle.barSummary).toBe('mean-sem');
    expect(imported.prismStyle.seriesPlotTypes.every(mode => mode.barSummary === 'mean-sem')).toBe(true);
    // Mixed native metrics must never be reported as a uniform SEM setting.
    view.setUint16(plots[0].start + 12, 1, true);
    zip.file(member, bytes);
    const mixed = await importPrismBuffer(await zip.generateAsync({ type: 'uint8array' }), name);
    expect(mixed.prismStyle.barSummary).toBeNull();
    expect(mixed.prismMeta.importLimitations).toEqual(expect.arrayContaining([
      expect.stringContaining('Native bar summaries differ between datasets')
    ]));
  });

  test.each(['prism', 'pzfx'])('imports grouped individual summary settings in %s', async extension => {
    for (const [suffix, summary] of [['', 'median-point'], ['-no-summary', 'none']]) {
      const name = `grouped-individual-2${suffix}.${extension}`;
      const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
      const imported = await importPrismBuffer(bytes, name);
      expect(imported.prismStyle.columnSummary).toBe(summary);
    }
  });

  test.each([
    ['grouped-individual-2-boxplot.prism', 'box'],
    ['grouped-individual-2-boxplot.pzfx', 'box'],
    ['grouped-individual-2-violinplot.prism', 'violin'],
    ['grouped-individual-2-violinplot.pzfx', 'violin']
  ])('imports grouped distribution %s as %s', async (name, graphType) => {
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
    const imported = await importPrismBuffer(bytes, name);
    expect(imported.prismMeta).toMatchObject({ component: 'box', tableFormat: 'grouped', graphType });
    expect(imported.prismStyle.graphType).toBe(graphType);
    expect(imported.prismStyle.seriesPlotTypes.map(series => series.graphType)).toEqual([graphType, graphType]);
  });

  test.each(['median-point', 'none'])('writes grouped individual %s by native series identity', async summary => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismCodec.js');
    const folder = path.join(__dirname, '../fixtures/prism-binary/v10/controlled');
    const name = 'grouped-individual-2-bar-upper.prism';
    const bytes = fs.readFileSync(path.join(folder, name));
    const imported = await importPrismBuffer(bytes, name);
    const source = await window.JSZip.loadAsync(bytes);
    const graph = await source.file(`graphs/${imported.prismSourceBinding.graphId}/data.bin`).async('uint8array');
    const original = graph.slice();
    // Reverse the projected groups without changing their native identities.
    const data = imported.importedRows.map(row => row.slice(3, 6).concat(row.slice(0, 3)));
    const after = window.Shared.prismCodec.patchGraphStyleFields(graph, [
      { path: '/payload/config/graphType', baseline: 'bar', value: 'strip' }
    ], { component: 'box', tableFormat: 'grouped', dataFormat: 'y_replicates', graphType: 'strip',
      groupedConditionCount: 3, seriesIndices: [1, 0], groupedPresentation: { data,
        config: { graphType: 'strip', tableFormat: 'grouped', individualSummary: summary } } }).after;
    expect(graph).toEqual(original);
    const outer = window.Shared.prismBinary.parseOuter(after);
    expect(window.Shared.prismBinary.extractColumnGraphType(outer)).toBe('strip');
    expect(window.Shared.prismBinary.extractSeriesPlotModes(outer).map(item => item.groupedSummary))
      .toEqual([summary, summary]);
    const referenceName = `grouped-individual-2${summary === 'none' ? '-no-summary' : ''}.prism`;
    const reference = await window.JSZip.loadAsync(fs.readFileSync(path.join(folder, referenceName)));
    const document = JSON.parse(await reference.file('document.json').async('string'));
    const expected = await reference.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const ranges = binary => {
      const records = window.Shared.prismBinary.parseOuter(binary).records.filter(record => record.type === 0x8028);
      const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
      return records.map(record => [view.getFloat64(record.start + 42, true), view.getFloat64(record.start + 50, true)]);
    };
    expect(ranges(after)).toEqual(ranges(expected));
  });

  test.each(['prism', 'pzfx'])('saves grouped individual values as upper SD bars in %s', async extension => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const name = `C&RwKingFisher_Fig2-individual.${extension}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
    const index = await importPrismBuffer(bytes, name);
    const table = index.prismTables.find(item => item.title === 'H3K4me3');
    const view = index.prismImportViews.find(item => item.tableId === table.id);
    const imported = await importPrismBuffer(bytes, name, {}, {
      prismTableId: table.id, prismGraphId: view.graphId,
      suppressPrismBatch: true
    });
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    const config = { graphType: 'strip', tableFormat: 'grouped', grouped: { replicatesPerGroup: 4 },
      errorMode: 'both', barSummary: 'mean-sd', pointMode: 'none', borderWidth: '1',
      colorMode: 'individual', colors: ['#7a7a7a', '#4d4d4d'], borderColors: ['#000000', '#000000'],
      shapeStyles: {} };
    const payload = { type: 'box', data: imported.importedRows, config };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, {}, metadata);
    const sourceProject = extension === 'prism' ? await window.JSZip.loadAsync(bytes) : window.Shared.pzfxTransport.open(bytes);
    const graph = extension === 'prism' ? await sourceProject.file(`graphs/${view.graphId}/data.bin`).async('uint8array')
      : sourceProject.readGraph(view.graphId);
    proof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(graph);
    const result = await window.Shared.prismWriter.preflight({ sourceBytes: bytes,
      descriptor: { sourceFormat: extension, baselineHash: await window.Shared.prismDocument.sha256(bytes),
        projectNotes: imported.prismProjectNotes, baselineProjectNotes: imported.prismProjectNotes },
      bindings: [{ tab: { id: 'grouped-bar-save', title: metadata.title, type: 'box',
        payload: { ...payload, config: { ...config, graphType: 'bar', errorMode: 'upper', borderWidth: '0' } },
        layout: {}, uiState: null },
      binding: { ...imported.prismSourceBinding, component: 'box', savebackProof: proof } }]
    });
    expect(result).toMatchObject({ available: true });
    const reopened = await importPrismBuffer(result.candidateBytes, name, {}, {
      prismTableId: table.id, prismGraphId: view.graphId,
      suppressPrismBatch: true
    });
    expect(reopened.prismMeta.graphType).toBe('bar');
    expect(reopened.prismStyle.barErrorMode).toBe('upper');
    expect(reopened.prismStyle.seriesStyles.map(item => item.fillColor.hex)).toEqual(['#7a7a7a', '#4d4d4d']);
    expect(reopened.importedRows).toEqual(imported.importedRows);
    const otherView = index.prismImportViews.find(item => item.graphId !== view.graphId);
    const otherBefore = extension === 'prism' ? await sourceProject.file(`graphs/${otherView.graphId}/data.bin`).async('uint8array')
      : sourceProject.readGraph(otherView.graphId);
    const savedProject = extension === 'prism' ? await window.JSZip.loadAsync(result.candidateBytes)
      : window.Shared.pzfxTransport.open(result.candidateBytes);
    const otherAfter = extension === 'prism' ? await savedProject.file(`graphs/${otherView.graphId}/data.bin`).async('uint8array')
      : savedProject.readGraph(otherView.graphId);
    expect(otherAfter).toEqual(otherBefore);
  });

  test.each(['prism', 'pzfx'])('preserves raw Column Bar summary and writes verified metric changes in %s', async extension => {
    require('../../js/shared/stats.js');
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const name = 'individual-baseline-bar.' + extension;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx', name));
    const imported = await importPrismBuffer(bytes, name);
    const { prismDocument, prismWriter, pzfxTransport } = window.Shared;
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    expect(imported.prismStyle.barSummary).toBe('mean-sd');
    const payload = { type: 'box', data: imported.importedRows, config: {
      graphType: 'bar', tableFormat: 'single', barSummary: imported.prismStyle.barSummary,
      errorMode: imported.prismStyle.barErrorMode
    } };
    const proof = await prismDocument.createSavebackProof(payload, {}, metadata);
    const graphId = imported.prismSourceBinding.graphId;
    const graph = extension === 'prism'
      ? await (await window.JSZip.loadAsync(bytes)).file('graphs/' + graphId + '/data.bin').async('uint8array')
      : pzfxTransport.open(bytes).readGraph(graphId);
    proof.prismGraphBinaryHash = await prismDocument.sha256(graph);
    const hash = await prismDocument.sha256(bytes);
    const preflight = current => prismWriter.preflight({ sourceBytes: bytes,
      descriptor: { sourceFormat: extension, baselineHash: hash,
        projectNotes: imported.prismProjectNotes, baselineProjectNotes: imported.prismProjectNotes },
      bindings: [{ tab: { id: 'bar-summary', title: metadata.title, type: 'box',
        payload: current, layout: {}, uiState: null },
        binding: { ...imported.prismSourceBinding, component: 'box', savebackProof: proof } }]
    });
    const nativeBounds = {
      'mean-sem': [3.977907545067406, 4.585154846037792, 7.0314598989960935],
      'mean-ci': [4.400537238992023, 5.589121405960439, 8.188742647800352],
      'mean-range': [4.3, 5.2, 7.8]
    };
    const unchanged = await preflight(payload);
    expect(unchanged).toMatchObject({ available: true, status: 'no-change' });
    for(const metric of ['mean-sem','mean-ci','mean-range']){
      const changed = { ...payload, config: { ...payload.config, barSummary: metric } };
      const result = await preflight(changed);
      if(!result.available) throw new Error(result.reason || 'Preflight rejected');
      expect(result.available).toBe(true);
      const reopened = await importPrismBuffer(result.candidateBytes, name, {}, {
        prismTableId: imported.prismTableId, prismGraphId: graphId, suppressPrismBatch: true
      });
      expect(reopened.prismStyle.barSummary).toBe(metric);
      expect(reopened.prismStyle.barErrorMode).toBe(imported.prismStyle.barErrorMode);
      expect(reopened.importedRows).toEqual(imported.importedRows);
      const changedGraph = extension === 'prism'
        ? await (await window.JSZip.loadAsync(result.candidateBytes)).file('graphs/' + graphId + '/data.bin').async('uint8array')
        : pzfxTransport.open(result.candidateBytes).readGraph(graphId);
      const outer = window.Shared.prismBinary.parseOuter(changedGraph);
      const view = new DataView(changedGraph.buffer, changedGraph.byteOffset, changedGraph.byteLength);
      const plots = outer.records.filter(record => record.type === 0x8028);
      expect(plots).toHaveLength(nativeBounds[metric].length);
      plots.forEach((plot,index) => {
        expect(view.getFloat64(plot.start+42,true)).toBe(0);
        expect(view.getFloat64(plot.start+50,true)).toBeCloseTo(nativeBounds[metric][index],10);
      });
    }
    for(const config of [{ barSummary:'median-ci' }, {barSummary:'mean-ci',stats:{ciLevel:.9}}]){
      const result = await preflight({ ...payload, config: { ...payload.config, ...config } });
      expect(result.available).toBe(false);
      expect(result.candidateBytes).toBeUndefined();
    }
    expect(await prismDocument.sha256(bytes)).toBe(hash);
  });

  test.each(['prism','pzfx'])('writes Grouped Bar uncertainty without changing its layout or direction in %s', async extension => {
    require('../../js/shared/stats.js');
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const name = 'grouped-individual-2-bar-bidirectional.' + extension;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
    const imported = await importPrismBuffer(bytes, name);
    const { prismDocument, prismWriter, pzfxTransport } = window.Shared;
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    expect(imported.prismStyle.barSummary).toBe('mean-sd');
    const payload = { type: 'box', data: imported.importedRows, config: {
      graphType: 'bar', tableFormat: 'grouped', grouped: {replicatesPerGroup:3},
      groupLayout:'interleaved', pointMode:'none', barSummary:'mean-sd', errorMode:'both'
    } };
    const proof = await prismDocument.createSavebackProof(payload, {}, metadata);
    const graphId = imported.prismSourceBinding.graphId;
    const readGraph = async bytes => extension === 'prism'
      ? (await window.JSZip.loadAsync(bytes)).file('graphs/' + graphId + '/data.bin').async('uint8array')
      : pzfxTransport.open(bytes).readGraph(graphId);
    proof.prismGraphBinaryHash = await prismDocument.sha256(await readGraph(bytes));
    const nativeBounds = {
      'mean-sem': [[19.845299461620748,26.097167540709727],[29.784749562978472,90.35799091378725]],
      'mean-ci': [[16.03172457649934,31.922499400526853],[26.87208363306991,120.16330090692757]],
      'mean-range': [[19,27],[29,98]]
    };
    const hash = await prismDocument.sha256(bytes);
    for(const metric of ['mean-sem','mean-ci','mean-range']){
      const current = {...payload,config:{...payload.config,barSummary:metric}};
      const result = await prismWriter.preflight({sourceBytes:bytes,
        descriptor:{sourceFormat:extension,baselineHash:hash,projectNotes:imported.prismProjectNotes,
          baselineProjectNotes:imported.prismProjectNotes},
        bindings:[{tab:{id:'grouped-metric',title:metadata.title,type:'box',payload:current,layout:{},uiState:null},
          binding:{...imported.prismSourceBinding,component:'box',savebackProof:proof}}]});
      if(!result.available) throw new Error(result.reason || 'Preflight rejected');
      expect(result.available).toBe(true);
      const reopened = await importPrismBuffer(result.candidateBytes,name,{},
        {prismTableId:imported.prismTableId,prismGraphId:graphId,suppressPrismBatch:true});
      expect(reopened.prismStyle.barSummary).toBe(metric);
      expect(reopened.prismStyle.barErrorMode).toBe('both');
      expect(reopened.importedRows).toEqual(imported.importedRows);
      const reader=window.Shared.prismBinary;
      const changedGraph = await readGraph(result.candidateBytes);
      const outer = reader.parseOuter(changedGraph);
      expect(reader.extractColumnGraphPresentation(outer).groupLayout).toBe('interleaved');
      const view = new DataView(changedGraph.buffer,changedGraph.byteOffset,changedGraph.byteLength);
      const plots = outer.records.filter(record => record.type === 0x8028);
      expect(plots).toHaveLength(nativeBounds[metric].length);
      plots.forEach((plot,index) => {
        expect(view.getFloat64(plot.start+42,true)).toBeCloseTo(nativeBounds[metric][index][0],10);
        expect(view.getFloat64(plot.start+50,true)).toBeCloseTo(nativeBounds[metric][index][1],10);
      });
    }
    expect(await prismDocument.sha256(bytes)).toBe(hash);
  });

  const barLayoutFixtureDir = path.join(__dirname, '../fixtures/prism-binary/v10/bar-layout-metrics');
  const barLayoutOracle = JSON.parse(fs.readFileSync(path.join(barLayoutFixtureDir,'native-extents.json'),'utf8'));
  test.each(Object.keys(barLayoutOracle).flatMap(kind => ['prism','pzfx'].map(extension => [kind,extension])))(
    'writes %s Bar metrics in %s with native plot and axis extents', async (kind,extension) => {
      require('../../js/shared/stats.js');
      require('../../js/shared/prismCapabilities.js');
      require('../../js/shared/prismDocument.js');
      require('../../js/shared/prismCodec.js');
      require('../../js/shared/prismWriter.js');
      require('../../js/shared/pzfxTransport.js');
      const name = kind + '.' + extension;
      const bytes = fs.readFileSync(path.join(barLayoutFixtureDir,name));
      const initial = await importPrismBuffer(bytes,name);
      const overlay = kind === 'column-horizontal-overlay';
      const selected = overlay ? initial.prismImportViews.find(view =>
        view.title === 'Scatter plot with bar (horizontal)') : null;
      if(overlay) expect(selected).toBeDefined();
      const imported = selected ? await importPrismBuffer(bytes,name,{},
        {prismTableId:selected.tableId,prismGraphId:selected.graphId,suppressPrismBatch:true}) : initial;
      const {prismDocument,prismWriter,prismBinary,pzfxTransport} = window.Shared;
      const binding = imported.prismSourceBinding;
      const graphId = binding.graphId;
      const column = binding.tableType === 'column';
      const metadata = {title:imported.prismStyle.title,type:'box',uiState:null};
      const readGraph = async (source,id=graphId) => extension === 'prism'
        ? (await window.JSZip.loadAsync(source)).file('graphs/'+id+'/data.bin').async('uint8array')
        : pzfxTransport.open(source).readGraph(id);
      const graph = await readGraph(bytes);
      const originalOuter = prismBinary.parseOuter(graph);
      const presentation = prismBinary.extractColumnGraphPresentation(originalOuter);
      const flipped = presentation.flipAxes;
      expect(imported.prismStyle.barSummary).toBe('mean-sd');
      const direction=overlay?'both':'upper';
      expect(imported.prismStyle.barErrorMode).toBe(direction);
      const config = {graphType:'bar',tableFormat:column?'single':'grouped',barSummary:'mean-sd',
        pointMode:overlay?'overlay':'none',errorMode:direction,flipAxes:flipped,
        ...(column?{}:{grouped:{replicatesPerGroup:3},groupLayout:presentation.groupLayout})};
      const payload = {type:'box',data:imported.importedRows,config};
      const proof = await prismDocument.createSavebackProof(payload,{},metadata);
      proof.prismGraphBinaryHash = await prismDocument.sha256(graph);
      const hash = await prismDocument.sha256(bytes);
      const readExtents = (binary,offset) => {
        const outer = prismBinary.parseOuter(binary);
        const modes = prismBinary.extractSeriesPlotModes(outer);
        const view = new DataView(binary.buffer,binary.byteOffset,binary.byteLength);
        const plots = outer.records.filter(record=>record.type===0x8028);
        const summaries = outer.records.filter(record=>record.type===0x0017&&record.size===60);
        const pair = (record,start) => [view.getFloat64(record.start+start,true),view.getFloat64(record.start+start+8,true)];
        return {series:Object.fromEntries(plots.map((plot,index)=>[modes[index].dataSetIndex,pair(plot,offset)])),
          axis:pair(summaries[offset===26?0:1],0)};
      };
      const offset=flipped?26:42;
      const otherOffset=flipped?42:26;
      const expectBounds=(actual,expected)=>{
        expect(Object.keys(actual.series)).toEqual(Object.keys(expected.series));
        for(const [index,bounds] of Object.entries(expected.series)){
          bounds.forEach((value,i)=>expect(actual.series[index][i]).toBeCloseTo(value,10));
        }
        expected.axis.forEach((value,i)=>expect(actual.axis[i]).toBeCloseTo(value,10));
      };
      const nativeBounds = metric => {
        const {pzfxAxis, ...bounds} = barLayoutOracle[kind][metric];
        return extension === 'pzfx' && pzfxAxis ? {...bounds,axis:pzfxAxis} : bounds;
      };
      expectBounds(readExtents(graph,offset),nativeBounds('mean-sd'));
      const dormant = readExtents(graph,otherOffset);
      const siblings = overlay ? await Promise.all(initial.prismImportViews.filter(view=>view.graphId!==graphId)
        .map(async view=>[view.graphId,await prismDocument.sha256(await readGraph(bytes,view.graphId))])) : [];
      for(const metric of ['mean-sem','mean-ci','mean-range']){
        const current={...payload,config:{...config,barSummary:metric}};
        const result=await prismWriter.preflight({sourceBytes:bytes,
          descriptor:{sourceFormat:extension,baselineHash:hash,projectNotes:imported.prismProjectNotes,
            baselineProjectNotes:imported.prismProjectNotes},
          bindings:[{tab:{id:'bar-layout-metric',title:metadata.title,type:'box',payload:current,layout:{},uiState:null},
            binding:{...binding,component:'box',savebackProof:proof}}]});
        if(!result.available) throw new Error(result.reason || 'Preflight rejected');
        const reopened=await importPrismBuffer(result.candidateBytes,name,{},
          {prismTableId:imported.prismTableId,prismGraphId:graphId,suppressPrismBatch:true});
        expect(reopened.prismStyle.barSummary).toBe(metric);
        expect(reopened.prismStyle.barErrorMode).toBe(direction);
        expect(reopened.importedRows).toEqual(imported.importedRows);
        const changedGraph=await readGraph(result.candidateBytes);
        expect(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(changedGraph))).toEqual(presentation);
        expectBounds(readExtents(changedGraph,offset),nativeBounds(metric));
        expect(readExtents(changedGraph,otherOffset)).toEqual(dormant);
        for(const [id,originalHash] of siblings){
          expect(await prismDocument.sha256(await readGraph(result.candidateBytes,id))).toBe(originalHash);
        }
      }
      expect(await prismDocument.sha256(bytes)).toBe(hash);
    },30000);

  test.each(['upper', 'both'])('matches Prism grouped %s SD ranges', async mode => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismCodec.js');
    const sourceName = 'grouped-individual-2-bar-upper.prism';
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', sourceName));
    const imported = await importPrismBuffer(bytes, sourceName);
    const source = await window.JSZip.loadAsync(bytes);
    const graph = await source.file(`graphs/${imported.prismSourceBinding.graphId}/data.bin`).async('uint8array');
    const after = window.Shared.prismCodec.patchGraphStyleFields(graph, [
      { path: '/payload/config/errorMode', baseline: 'upper', value: mode }
    ], { component: 'box', tableFormat: 'grouped', dataFormat: 'y_replicates', graphType: 'bar',
      groupedConditionCount: 3, seriesIndices: [0, 1],
      groupedPresentation: { data: imported.importedRows, config: { graphType: 'bar', tableFormat: 'grouped',
        pointMode: 'none', barSummary: 'mean-sd', errorMode: mode } } }).after;
    const reference = await window.JSZip.loadAsync(fs.readFileSync(path.join(__dirname,
      '../fixtures/prism-binary/v10/controlled', `grouped-individual-2-bar-${mode === 'both' ? 'bidirectional' : 'upper'}.prism`)));
    const document = JSON.parse(await reference.file('document.json').async('string'));
    const expected = await reference.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const extents = binary => {
      const outer = window.Shared.prismBinary.parseOuter(binary);
      const data = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
      return outer.records.filter(record => record.type === 0x8028).map(record =>
        [data.getFloat64(record.start + 42, true), data.getFloat64(record.start + 50, true)]);
    };
    const actualRanges = extents(after), expectedRanges = extents(expected);
    actualRanges.forEach((range, index) => range.forEach((value, bound) =>
      expect(value).toBeCloseTo(expectedRanges[index][bound], 8)));
    const editedRows = imported.importedRows.map(row => row.slice());
    for (let row = 2; row < 5; row++) editedRows[row][0] = 40;
    const edited = window.Shared.prismCodec.patchGraphStyleFields(graph, [
      { path: '/payload/config/errorMode', baseline: 'upper', value: mode }
    ], { component: 'box', tableFormat: 'grouped', dataFormat: 'y_replicates', graphType: 'bar',
      groupedConditionCount: 3, seriesIndices: [0, 1],
      groupedPresentation: { data: editedRows, config: { graphType: 'bar', tableFormat: 'grouped',
        pointMode: 'none', barSummary: 'mean-sd', errorMode: mode } } }).after;
    expect(extents(edited)[0][1]).toBeCloseTo(40, 8);
    expect(extents(edited)[1]).toEqual(actualRanges[1]);
  });

  test.each(['prism', 'pzfx'])('saves grouped single observations as bars in %s', async extension => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const folder = extension === 'prism' ? 'controlled' : 'matched-pzfx';
    const name = `grouped-individual.${extension}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10', folder, name));
    const imported = await importPrismBuffer(bytes, name);
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    const config = { graphType: 'strip', tableFormat: 'grouped', grouped: { replicatesPerGroup: 3 },
      errorMode: 'both', barSummary: 'mean-sd', pointMode: 'none', borderWidth: '1',
      colorMode: 'individual', colors: ['#0000ff', '#ff0000', '#808080'],
      borderColors: ['#000000', '#000000', '#000000'], shapeStyles: {} };
    const payload = { type: 'box', data: imported.importedRows, config };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, {}, metadata);
    const sourceProject = extension === 'prism' ? await window.JSZip.loadAsync(bytes) : window.Shared.pzfxTransport.open(bytes);
    const graph = extension === 'prism'
      ? await sourceProject.file(`graphs/${imported.prismSourceBinding.graphId}/data.bin`).async('uint8array')
      : sourceProject.readGraph(imported.prismSourceBinding.graphId);
    proof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(graph);
    const result = await window.Shared.prismWriter.preflight({ sourceBytes: bytes,
      descriptor: { sourceFormat: extension, baselineHash: await window.Shared.prismDocument.sha256(bytes),
        projectNotes: imported.prismProjectNotes, baselineProjectNotes: imported.prismProjectNotes },
      bindings: [{ tab: { id: 'grouped-single-save', title: metadata.title, type: 'box',
        payload: { ...payload, config: { ...config, graphType: 'bar', errorMode: 'upper', borderWidth: '0' } },
        layout: {}, uiState: null },
      binding: { ...imported.prismSourceBinding, component: 'box', savebackProof: proof } }]
    });
    expect(result).toMatchObject({ available: true });
    const reopened = await importPrismBuffer(result.candidateBytes, name);
    expect(reopened.prismMeta.graphType).toBe('bar');
    expect(reopened.prismStyle.seriesStyles.map(item => item.fillColor.hex)).toEqual(config.colors);
    expect(reopened.importedRows).toEqual(imported.importedRows);
  });

  test.each(['prism', 'pzfx'])('writes a mixed imported Column style batch in %s', async extension => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const name = `individual-baseline.${extension}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx', name));
    const imported = await importPrismBuffer(bytes, name);
    const binding = { ...imported.prismSourceBinding, component: 'box' };
    const graphBytes = extension === 'pzfx'
      ? window.Shared.pzfxTransport.open(bytes).readGraph(binding.graphId)
      : await window.JSZip.loadAsync(bytes).then(async zip => new Uint8Array(await zip
        .file(`graphs/${binding.graphId}/data.bin`).async('uint8array')));
    const originalGraph = graphBytes.slice();
    const nativeThickness = window.Shared.prismBinary.extractAxisThickness(
      window.Shared.prismBinary.parseOuter(graphBytes));
    const axis = window.Shared.tableImport.resolvePrismAxisStyle(imported.prismStyle);
    const graphFonts = extension === 'pzfx'
      ? window.Shared.prismBinary.templateFontDirectory(window.Shared.prismBinary.parseOuter(graphBytes))
      : await window.JSZip.loadAsync(bytes).then(async zip => window.Shared.prismBinary.parseFontTable(
        new Uint8Array(await zip.file('misc/used_fonts.bin').async('uint8array'))).fonts);
    const alternateFontFamily = graphFonts.find(font => font.usableFamilyName && font.name !== 'Arial'
      && !/(?:symbol|wingdings|webdings|dingbats)/i.test(font.name))?.name;
    expect(alternateFontFamily).toBeDefined();
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    const payload = { type: 'box', data: imported.importedRows, config: {
      graphType: imported.prismMeta.graphType,
      tableFormat: imported.prismMeta.tableFormat,
      title: imported.prismStyle.title,
      axis: { strokeWidth: axis.strokeWidth, color: axis.color },
      fontStyles: window.Shared.tableImport.resolvePrismFontStyles(imported.prismStyle),
      pointStyles: {}, pointMode: 'overlay', showGrid: axis.showGrid
    } };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, {}, metadata);
    proof.prismAxisThicknessPoints = nativeThickness.points;
    proof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(graphBytes);
    const sourceHash = await window.Shared.prismDocument.sha256(bytes);

    if (extension === 'prism') {
      payload.config.graphType = 'bar';
      payload.config.errorMode = 'both';
    }
    payload.config.title = 'Imported Column style batch';
    payload.config.axis = { ...payload.config.axis,
      strokeWidth: 0.9576 * 3 + 0.9592, color: '#d12345' };
    payload.config.showGrid = true;
    payload.config.fontStyles = {
      ...payload.config.fontStyles,
      graphTitle: { ...payload.config.fontStyles.graphTitle, fontFamily: alternateFontFamily, fontSize: '16pt',
        fontWeight: '700', fontStyle: 'italic', fill: '#67293b' },
      xTick: { ...payload.config.fontStyles.xTick, fontFamily: alternateFontFamily, fontSize: '14pt',
        fontWeight: '400', fontStyle: 'italic', fill: '#994411' },
      yTick: { ...payload.config.fontStyles.yTick, fontFamily: alternateFontFamily, fontSize: '13pt',
        fontWeight: '700', fontStyle: 'italic', fill: '#336688' }
    };
    payload.config.pointStyles = {
      0: { shape: 'triangle-down', fill: '#008000', borderColor: '#ff00ff',
        borderWidth: 0.9576 * 2 + 0.9592, size: 7 },
      1: { shape: 'star', fill: '#b00020', size: 10 },
      2: { shape: 'square', fill: '#dda900', borderColor: '#1d77aa',
        borderWidth: 0.9576 + 0.9592, size: 8 }
    };

    const result = await window.Shared.prismWriter.preflight({ sourceBytes: bytes,
      descriptor: { sourceFormat: extension, baselineHash: sourceHash,
        projectNotes: imported.prismProjectNotes, baselineProjectNotes: imported.prismProjectNotes },
      bindings: [{ tab: { id: `mixed-column-${extension}`, title: metadata.title, type: 'box',
        payload, layout: {}, uiState: null },
      binding: { ...binding, savebackProof: proof } }]
    });
    if (!result.available) throw new Error(JSON.stringify({ reason: result.reason, changes: result.changes,
      conflicts: result.conflicts }, null, 2));
    expect(result).toMatchObject({ available: true });
    expect(graphBytes).toEqual(originalGraph);
    if (process.env.PRISM_STYLE_BATCH_OUTPUT) {
      fs.mkdirSync(process.env.PRISM_STYLE_BATCH_OUTPUT, { recursive: true });
      fs.writeFileSync(path.join(process.env.PRISM_STYLE_BATCH_OUTPUT, `mixed-${extension}-source.${extension}`), bytes);
      fs.writeFileSync(path.join(process.env.PRISM_STYLE_BATCH_OUTPUT, `mixed-${extension}-candidate.${extension}`),
        result.candidateBytes);
    }

    const reopened = await importPrismBuffer(result.candidateBytes, name, {}, {
      prismTableId: imported.prismTableId, prismGraphId: binding.graphId,
      suppressPrismBatch: true
    });
    expect(reopened.prismMeta.graphType).toBe(extension === 'prism' ? 'bar' : imported.prismMeta.graphType);
    if (extension === 'prism') {
      expect(reopened.prismGraphBinary.columnPointMode).toBe('overlay');
      expect(reopened.prismGraphBinary.columnGraphType).toBe('bar');
      expect(reopened.prismStyle.seriesPlotTypes).toHaveLength(3);
      expect(reopened.prismStyle.seriesPlotTypes.every(mode => mode.presentationCode === 2
        && mode.columnSummary === 'mean-sd' && mode.errorDirectionCode === 2)).toBe(true);
    }
    expect(reopened.prismStyle.title).toBe('Imported Column style batch');
    expect(reopened.prismStyle.axisThickness.points).toBe(3);
    expect(reopened.prismStyle.axisPresentation.stroke).toBe('#d12345');
    expect(reopened.prismStyle.axisPresentation.x.textColor.hex).toBe('#994411');
    expect(reopened.prismStyle.axisPresentation.primaryY.textColor.hex).toBe('#336688');
    expect(reopened.prismStyle.axisTextStyles).toMatchObject({
      x: { fontSizePt: 14, bold: false, italic: true },
      y: { fontSizePt: 13, bold: true, italic: true }
    });
    expect(window.Shared.tableImport.resolvePrismFontStyles(reopened.prismStyle)).toMatchObject({
      graphTitle: { fontFamily: alternateFontFamily, fontSize: '16pt', fontWeight: '700', fontStyle: 'italic' },
      xTick: { fontFamily: alternateFontFamily, fontSize: '14pt', fontWeight: '400', fontStyle: 'italic' },
      yTick: { fontFamily: alternateFontFamily, fontSize: '13pt', fontWeight: '700', fontStyle: 'italic' }
    });
    const styles = reopened.prismStyle.seriesStyles;
    expect(styles[0]).toMatchObject({ shape: 'triangle-down', symbolColor: { hex: '#008000' },
      symbolBorderColor: { hex: '#ff00ff' }, symbolSize: 7 });
    expect(styles[1]).toMatchObject({ shape: 'star', shapeCode: 22,
      symbolColor: { hex: '#b00020' }, symbolSize: 10 });
    expect(styles[2]).toMatchObject({ shape: 'square', symbolColor: { hex: '#dda900' },
      symbolBorderColor: { hex: '#1d77aa' }, symbolSize: 8 });
    expect(reopened.importedRows).toEqual(imported.importedRows);
  });

  test.each(['prism', 'pzfx'])('decodes log and linear axis settings independently in %s', async extension => {
    for (const [suffix, expectedScale, expectedBounds] of [
      ['', { type: 'log', base: 2, code: 2 }, { min: 1, max: 2 }],
      ['-linear', { type: 'linear', code: 0 }, null],
      ['-scalechange', { type: 'linear', code: 0 }, { min: 0, max: 3 }]
    ]) {
      const name = `subclones-Foxa1-washout${suffix}.${extension}`;
      const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
      const index = await importPrismBuffer(bytes, name);
      const table = index.prismTables.find(item => item.title === 'values +1');
      const view = index.prismImportViews.find(item => item.tableId === table.id);
      const imported = await importPrismBuffer(bytes, name, {}, {
        prismTableId: table.id, prismGraphId: view.graphId,
        suppressPrismBatch: true
      });
      expect(imported.prismStyle.axisScales.primaryY).toEqual(expectedScale);
      if (expectedBounds) {
        expect(window.Shared.tableImport.resolvePrismAxisStyle(imported.prismStyle).ranges.y)
          .toMatchObject(expectedBounds);
      }
    }
  });

  test.each(['prism', 'pzfx'])('imports verified Column summary modes in %s', async extension => {
    for (const [suffix, summary] of [['-linear', 'mean-sd'], ['-linear-mean', 'mean-point'],
      ['-linear-mean-SEM', 'mean-sem'], ['-no-error-bar', 'none']]) {
      const name = `subclones-Foxa1-washout${suffix}.${extension}`;
      const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
      const index = await importPrismBuffer(bytes, name);
      const table = index.prismTables.find(item => item.title === 'Data 1');
      const view = index.prismImportViews.find(item => item.tableId === table.id);
      const imported = await importPrismBuffer(bytes, name, {}, {
        prismTableId: table.id, prismGraphId: view.graphId,
        suppressPrismBatch: true
      });
      expect(imported.prismStyle.columnSummary).toBe(summary);
    }
  });

  test.each(['prism', 'pzfx'])('writes the alternative native Column summary profile in %s without changing its header', async format => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    require('../../js/shared/stats.js');
    const filename = `subclones-Foxa1-washout-linear.${format}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', filename));
    const index = await importPrismBuffer(bytes, filename);
    const table = index.prismTables.find(item => item.title === 'Data 1');
    const view = index.prismImportViews.find(item => item.tableId === table.id);
    const options = { prismTableId: table.id, prismGraphId: view.graphId, suppressPrismBatch: true };
    const imported = await importPrismBuffer(bytes, filename, {}, options);
    const { prismBinary, prismDocument, prismWriter, pzfxTransport } = window.Shared;
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    const baseline = { type: 'box', data: imported.importedRows, config: {
      graphType: 'strip', individualSummary: imported.prismStyle.columnSummary, stats: { ciLevel: 0.95 }
    } };
    expect(baseline.config.individualSummary).toBe('mean-sd');
    const graphId = imported.prismSourceBinding.graphId;
    const graphBytes = async source => format === 'pzfx' ? pzfxTransport.open(source).readGraph(graphId)
      : (await window.JSZip.loadAsync(source)).file(`graphs/${graphId}/data.bin`).async('uint8array');
    const original = await graphBytes(bytes);
    const header = binary => {
      const record = prismBinary.parseOuter(binary).records.find(item => item.type === 0x0013 && item.size === 48);
      return binary[record.start + 26];
    };
    const proof = await prismDocument.createSavebackProof(baseline, {}, metadata);
    proof.prismGraphBinaryHash = await prismDocument.sha256(original);
    const binding = { ...imported.prismSourceBinding, component: 'box', savebackProof: proof };
    for (const summary of ['mean-point', 'mean-sem', 'none', 'median-point', 'mean-ci', 'geo-mean-ci']) {
      const tab = { id: 'alternate-summary', ...metadata, layout: {}, payload: {
        ...baseline, config: { ...baseline.config, individualSummary: summary }
      } };
      const result = await prismWriter.preflight({ sourceBytes: bytes,
        descriptor: { sourceFormat: format, baselineHash: await prismDocument.sha256(bytes),
          projectNotes: imported.prismProjectNotes, baselineProjectNotes: imported.prismProjectNotes },
        bindings: [{ tab, binding }]
      });
      if (summary === 'geo-mean-ci') {
        // This fixture contains zeros; a geometric summary is not a valid
        // ordinary edit regardless of the native alternate flag.
        expect(result.available).toBe(false);
        expect(result.candidateBytes).toBeUndefined();
        expect(result.reason).toMatch(/positive observations/);
        continue;
      }
      expect(result.available).toBe(true);
      const candidate = await graphBytes(result.candidateBytes);
      expect(header(candidate)).toBe(header(original));
      const modes = prismBinary.extractSeriesPlotModes(prismBinary.parseOuter(candidate));
      const expectedFlag = ['mean-point', 'mean-sem', 'none'].includes(summary) ? 1 : 0;
      expect(modes.every(mode => mode.columnSummary === summary && (mode.presentationFlags & 1) === expectedFlag)).toBe(true);
      const reopened = await importPrismBuffer(result.candidateBytes, filename, {}, options);
      expect(reopened.prismStyle.columnSummary).toBe(summary);
      expect(reopened.importedRows).toEqual(imported.importedRows);
    }
  });

  test.each([
    ['prism', false], ['prism', true], ['pzfx', false], ['pzfx', true]
  ])('writes verified contextual geometric CI selectors in %s (log10=%s)', async (format, log) => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/pzfxTransport.js');
    require('../../js/shared/stats.js');
    const filename = `individual-baseline.${format}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx', filename));
    const imported = await importPrismBuffer(bytes, filename);
    const { prismBinary: reader, prismCodec: codec, pzfxTransport } = window.Shared;
    const graphId = imported.prismSourceBinding.graphId;
    const raw = format === 'pzfx' ? pzfxTransport.open(bytes).readGraph(graphId)
      : await (await window.JSZip.loadAsync(bytes)).file(`graphs/${graphId}/data.bin`).async('uint8array');
    const source = log ? codec.patchAxisNumericFields(raw,
      [{ path: '/payload/config/logScale', baseline: false, value: true }], { component: 'box' }).after : raw.slice();
    const outer = reader.parseOuter(source);
    const presentation = outer.records.find(item => item.type === 0x009e && item.size === 142);
    const plots = outer.records.filter(item => item.type === 0x8028);
    // Reproduce only the verified alternate selector/flag records from the
    // paired native atlas references; the separate native oracle uses
    // independent user-authored projects.
    for (const plot of plots) {
      source[plot.start + 12] = 3;
      source[plot.start + 58] = 12;
      source[plot.start + 59] = 0;
      source[plot.start + 112] = log ? 0x21 : 0x20;
    }
    source[presentation.start + 12] = log ? 134 : 132;
    const options = { sourceFormat: format, component: 'box', tableFormat: 'column',
      dataFormat: 'y_single', graphType: 'strip', seriesIndices: [0, 1, 2],
      columnPresentation: { data: imported.importedRows, config: { stats: { ciLevel: 0.95 } } } };
    const field = '/payload/config/individualSummary';
    expect(codec.readGraphStyleBaseline(source, field, options)).toEqual({ found: true, value: 'geo-mean-ci' });
    const corrupt = source.slice();
    corrupt[presentation.start + 12] = 131;
    expect(codec.readGraphStyleBaseline(corrupt, field, options)).toEqual({ found: false });
    expect(() => codec.patchGraphStyleFields(corrupt, [
      { path: field, baseline: 'geo-mean-ci', value: 'median-point' }
    ], options)).toThrow(/records disagree/);
    const before = source.slice();
    const originalRanges = reader.extractAxisRanges(outer);
    for (const summary of Object.keys(reader.columnIndividualSummaries).filter(key => key !== 'geo-mean-ci')) {
      const result = codec.patchGraphStyleFields(source, [
        { path: field, baseline: 'geo-mean-ci', value: summary }
      ], options).after;
      const decoded = reader.parseOuter(result);
      const alternate = log && ['mean-sd', 'median-point', 'none'].includes(summary) ? 1 : 0;
      expect(reader.extractSeriesPlotModes(decoded).every(mode =>
        mode.columnSummary === summary && (mode.presentationFlags & 1) === alternate)).toBe(true);
      expect(codec.readGraphStyleBaseline(result, field, options)).toEqual({ found: true, value: summary });
      expect(reader.extractAxisRanges(decoded)).toEqual(originalRanges);
      expect(result[presentation.start + 12]).toBe(reader.columnIndividualSummaries[summary].presentationCode);
      const restored = codec.patchGraphStyleFields(result, [
        { path: field, baseline: summary, value: 'geo-mean-ci' }
      ], options).after;
      expect(codec.readGraphStyleBaseline(restored, field, options)).toEqual({ found: true, value: 'geo-mean-ci' });
    }
    expect(source).toEqual(before);
  });

  test('decodes Column individual summaries independently of their error code', async () => {
    const name = 'subclones-Foxa1-washout-linear.prism';
    const source = await window.JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name)));
    const document = JSON.parse(await source.file('document.json').async('string'));
    const graph = await source.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const outer = reader.parseOuter(graph);
    const data = new DataView(graph.buffer, graph.byteOffset, graph.byteLength);
    for(const [error, flags, draw, center, expected] of [
      [3, 0x0800, 12, 0, 'mean-ci'],
      [3, 0x0800, 12, 4, 'median-iqr'],
      [3, 0x0820, 12, 0, 'geo-mean-ci'],
      [0, 0x0801, 12, 0, 'mean-point'],
      [1, 0x0801, 12, 0, 'mean-sd'],
      [2, 0x0801, 12, 0, 'mean-sem'],
      [0, 0x0801, 8, 0, 'none'],
      [3, 0x0821, 12, 0, null],
      [1, 0x0821, 12, 0, null],
      [7, 0x0800, 12, 4, 'median-ci'],
      [0, 0x0800, 8, 0, 'none'],
      [7, 0x0820, 12, 0, null]
    ]){
      for(const plot of outer.records.filter(record => record.type === 0x8028 && record.size === 144)){
        data.setUint16(plot.start + 10, 1, true);
        data.setUint16(plot.start + 12, error, true);
        data.setUint8(plot.start + 58, draw);
        data.setUint8(plot.start + 59, center);
        data.setUint16(plot.start + 110, 2, true);
        data.setUint16(plot.start + 112, flags, true);
      }
      const summaries = reader.extractSeriesPlotModes(reader.parseOuter(graph)).map(plot => plot.columnSummary);
      expect(new Set(summaries)).toEqual(new Set([expected]));
    }

    // Native logarithmic geometric-mean CI has an additional flag. It must
    // not be reinterpreted as an arithmetic mean or accepted on a linear axis.
    const valueScale = outer.records.filter(record => record.type === 0x00a5)[1];
    const scaleCode = data.getUint16(valueScale.start + 64, true);
    const scaleMirror = data.getUint16(valueScale.start + 66, true);
    const plots = outer.records.filter(record => record.type === 0x8028);
    for (const plot of plots) {
      data.setUint16(plot.start + 12, 3, true);
      data.setUint16(plot.start + 112, 0x0821, true);
    }
    data.setUint16(valueScale.start + 64, 1, true);
    data.setUint16(valueScale.start + 66, 1, true);
    expect(reader.extractSeriesPlotModes(reader.parseOuter(graph)).map(plot => plot.columnSummary))
      .toEqual(plots.map(() => 'geo-mean-ci'));
    for (const [error, center, draw, expected] of [
      [1, 0, 12, 'mean-sd'], [0, 4, 12, 'median-point'], [0, 0, 8, 'none'],
      [3, 0, 12, null], [2, 0, 12, null]
    ]) {
      for (const plot of plots) {
        data.setUint16(plot.start + 12, error, true);
        data.setUint8(plot.start + 58, draw);
        data.setUint8(plot.start + 59, center);
        data.setUint16(plot.start + 112, 0x0801, true);
      }
      expect(reader.extractSeriesPlotModes(reader.parseOuter(graph)).map(plot => plot.columnSummary))
        .toEqual(plots.map(() => expected));
    }
    for (const plot of plots) {
      data.setUint16(plot.start + 12, 3, true);
      data.setUint8(plot.start + 58, 12);
      data.setUint16(plot.start + 112, 0x0821, true);
    }
    data.setUint16(valueScale.start + 66, 2, true);
    expect(reader.extractSeriesPlotModes(reader.parseOuter(graph)).map(plot => plot.columnSummary))
      .toEqual(plots.map(() => null));
    data.setUint16(valueScale.start + 64, scaleCode, true);
    data.setUint16(valueScale.start + 66, scaleMirror, true);

    require('../../js/shared/stats.js');
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismCodec.js');
    for(const plot of plots){
      data.setUint8(plot.start + 12, 0);
      data.setUint8(plot.start + 58, 8);
      data.setUint8(plot.start + 59, 0);
      data.setUint8(plot.start + 112, 0);
    }
    data.setUint8(outer.records.find(record => record.type === 0x0013 && record.size === 48).start + 26, 17);
    data.setUint8(outer.records.find(record => record.type === 0x009e && record.size === 142).start + 12, 144);
    const codec = window.Shared.prismCodec;
    const field = '/payload/config/individualSummary';
    const options = { sourceFormat: 'prism', component: 'box', tableFormat: 'column',
      dataFormat: 'y_single', graphType: 'strip', seriesIndices: [2, 0, 1],
      columnPresentation: { data: [['C', 'A', 'B'], [1, 1, 2], [2, 3, 4], [2, 99, 6]],
        exclusions: { cells: [[3, 1]] }, config: {} } };
    const before = graph.slice();
    const target = codec.patchGraphStyleFields(graph, [
      { path: field, baseline: 'none', value: 'mean-ci' }
    ], options).after;
    expect(graph).toEqual(before);
    expect(codec.readGraphStyleBaseline(target, field, options)).toEqual({ found: true, value: 'mean-ci' });
    const decoded = reader.parseOuter(target);
    const patched = new DataView(target.buffer, target.byteOffset, target.byteLength);
    const offsets = decoded.records.filter(record => record.type === 0x8028);
    expect(patched.getFloat64(offsets[0].start + 50, true)).toBeCloseTo(2 + window.Shared.stats.studentTQuantile(0.975, 1));
    expect(patched.getFloat64(offsets[2].start + 50, true)).toBeCloseTo(3.1008842433);
  });

  test.each(['prism', 'pzfx'])('imports independent title visibility in %s', async extension => {
    for (const [suffix, graphHidden, xHidden] of [['', true, true], ['-title', false, true], ['-XTitle', true, false]]) {
      const name = `subclones-Foxa1-washout${suffix}.${extension}`;
      const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
      const index = await importPrismBuffer(bytes, name);
      const table = index.prismTables.find(item => item.title === 'Data 1');
      const view = index.prismImportViews.find(item => item.tableId === table.id);
      const imported = await importPrismBuffer(bytes, name, {}, {
        prismTableId: table.id, prismGraphId: view.graphId,
        suppressPrismBatch: true
      });
      const styles = window.Shared.tableImport.resolvePrismFontStyles(imported.prismStyle);
      expect(imported.prismStyle.title).toBe('Foxa1');
      expect(styles.graphTitle.hidden).toBe(graphHidden);
      expect(styles.xTitle.hidden).toBe(xHidden);
      expect(styles.yTitle.hidden).toBe(false);
    }
  });

  test.each([['prism', 'xTitle'], ['prism', 'graphTitle'], ['pzfx', 'xTitle'], ['pzfx', 'graphTitle']])(
    'saves and reimports independent title visibility in %s (%s)', async (extension, shownRole) => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const name = `subclones-Foxa1-washout.${extension}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
    const index = await importPrismBuffer(bytes, name);
    const table = index.prismTables.find(item => item.title === 'Data 1');
    const view = index.prismImportViews.find(item => item.tableId === table.id);
    const imported = await importPrismBuffer(bytes, name, {}, {
      prismTableId: table.id, prismGraphId: view.graphId,
      suppressPrismBatch: true
    });
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    const payload = { type: 'box', data: imported.importedRows,
      config: { graphType: 'strip', fontStyles: { graphTitle: { hidden: true }, xTitle: { hidden: true } } } };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, {}, metadata);
    const graph = extension === 'prism'
      ? await (await window.JSZip.loadAsync(bytes)).file(`graphs/${view.graphId}/data.bin`).async('uint8array')
      : window.Shared.pzfxTransport.open(bytes).readGraph(view.graphId);
    proof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(graph);
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: bytes,
      descriptor: { sourceFormat: extension, baselineHash: await window.Shared.prismDocument.sha256(bytes),
        projectNotes: imported.prismProjectNotes, baselineProjectNotes: imported.prismProjectNotes },
      bindings: [{ tab: { id: 'title-save', title: metadata.title, type: 'box',
        payload: { ...payload, config: { ...payload.config, fontStyles: {
          graphTitle: shownRole === 'graphTitle' ? {} : { hidden: true },
          xTitle: shownRole === 'xTitle' ? {} : { hidden: true }
        } } },
        layout: {}, uiState: null },
      binding: { ...imported.prismSourceBinding, component: 'box', savebackProof: proof } }]
    });
    expect(result.available).toBe(true);
    const reopened = await importPrismBuffer(result.candidateBytes, name, {}, {
      prismTableId: table.id, prismGraphId: view.graphId,
      suppressPrismBatch: true
    });
    const styles = window.Shared.tableImport.resolvePrismFontStyles(reopened.prismStyle);
    expect(styles.graphTitle.hidden).toBe(shownRole !== 'graphTitle');
    expect(styles.xTitle.hidden).toBe(shownRole !== 'xTitle');
    expect(reopened.prismStyle.xLabel).toBe('XTitle');
  });

  test.each(['prism', 'pzfx'])('saves and reimports the verified axis scale in %s', async extension => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const name = `subclones-Foxa1-washout.${extension}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
    const index = await importPrismBuffer(bytes, name);
    const table = index.prismTables.find(item => item.title === 'values +1');
    const view = index.prismImportViews.find(item => item.tableId === table.id);
    const imported = await importPrismBuffer(bytes, name, {}, {
      prismTableId: table.id, prismGraphId: view.graphId,
      suppressPrismBatch: true
    });
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    const payload = { type: 'box', data: imported.importedRows,
      config: { graphType: 'bar', logScale: true, logBase: '2', yMin: '1', yMax: '2' } };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, {}, metadata);
    const graph = extension === 'prism'
      ? await (await window.JSZip.loadAsync(bytes)).file(`graphs/${view.graphId}/data.bin`).async('uint8array')
      : window.Shared.pzfxTransport.open(bytes).readGraph(view.graphId);
    proof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(graph);
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: bytes,
      descriptor: { sourceFormat: extension, baselineHash: await window.Shared.prismDocument.sha256(bytes),
        projectNotes: imported.prismProjectNotes, baselineProjectNotes: imported.prismProjectNotes },
      bindings: [{ tab: { id: 'axis-save', title: metadata.title, type: 'box',
        payload: { ...payload, config: { ...payload.config, logScale: false } }, layout: {}, uiState: null },
      binding: { ...imported.prismSourceBinding, component: 'box', savebackProof: proof } }]
    });
    expect(result.available).toBe(true);
    const reopened = await importPrismBuffer(result.candidateBytes, name, {}, {
      prismTableId: table.id, prismGraphId: view.graphId,
      suppressPrismBatch: true
    });
    expect(reopened.prismStyle.axisScales.primaryY.type).toBe('linear');
    expect(window.Shared.tableImport.resolvePrismAxisStyle(reopened.prismStyle).ranges.y)
      .toMatchObject({ min: 1, max: 2 });
  });

  test('PZFX copy hides and restores existing legends without changing their labels', async () => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const name = 'grouped-bar.pzfx';
    const source = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx', name));
    const { prismDocument: doc, prismWriter: writer, pzfxTransport: transport } = window.Shared;
    const run = async (bytes, visible) => {
      const imported = await importPrismBuffer(bytes, name);
      expect(imported.prismStyle.legendVisible).toBe(!visible);
      const binding = imported.prismSourceBinding;
      const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
      const payload = { type: 'box', data: imported.importedRows,
        config: { graphType: imported.prismMeta.graphType, showLegend: !visible } };
      const proof = await doc.createSavebackProof(payload, {}, metadata);
      proof.prismGraphBinaryHash = await doc.sha256(transport.open(bytes).readGraph(binding.graphId));
      const result = await writer.preflight({ sourceBytes: bytes,
        descriptor: { sourceFormat: 'pzfx', baselineHash: await doc.sha256(bytes),
          projectNotes: imported.prismProjectNotes, baselineProjectNotes: imported.prismProjectNotes },
        bindings: [{ tab: { id: 'legend-copy', ...metadata, layout: {},
          payload: { ...payload, config: { ...payload.config, showLegend: visible } } },
        binding: { ...binding, component: 'box', savebackProof: proof } }] });
      expect(result.available).toBe(true);
      const reopened = await importPrismBuffer(result.candidateBytes, name);
      expect(reopened.prismStyle.legendVisible).toBe(visible);
      expect(reopened.prismStyle.seriesLegendLabels).toEqual(imported.prismStyle.seriesLegendLabels);
      expect(reopened.importedRows).toEqual(imported.importedRows);
      return result.candidateBytes;
    };
    const hidden = await run(source, false);
    await run(hidden, true);
  });

  test.each(['prism', 'pzfx'])('imports flipped grouped bars from %s without losing native styling', async extension => {
    const folder = extension === 'prism' ? 'controlled' : 'matched-pzfx';
    const name = `grouped-bar-flipped.${extension}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10', folder, name));
    const imported = await importPrismBuffer(bytes, name);
    expect(imported.prismMeta).toMatchObject({ component: 'box', tableFormat: 'grouped', graphType: 'bar', flipAxes: true });
    expect(imported.prismStyle).toMatchObject({ graphType: 'bar', flipAxes: true, legendVisible: true });
    expect(imported.prismStyle.seriesStyles.map(style => style.fillColor.hex)).toEqual(['#0000ff', '#ff0000', '#808080']);
  });

  test.each([
    ['prism', 'individual', 'strip'], ['pzfx', 'individual', 'strip'],
    ['prism', 'bar', 'bar'], ['pzfx', 'bar', 'bar']
  ])('saves stable grouped %s %s styles to the native series and rejects conflicting conditions', async (extension, kind, graphType) => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const folder = extension === 'prism' ? 'controlled' : 'matched-pzfx';
    const name = `grouped-${kind}.${extension}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10', folder, name));
    const imported = await importPrismBuffer(bytes, name);
    const collection = kind === 'individual' ? 'pointStyles' : 'shapeStyles';
    const baselinePayload = { type: 'box', data: imported.importedRows, config: {
      graphType, tableFormat: 'grouped', styleIndexing: 'column-v1', grouped: { replicatesPerGroup: 3 },
      [collection]: Object.fromEntries(Array.from({ length: 9 }, (_, column) => [column, {
        fill: kind === 'individual' ? '#000000' : ['#0000ff', '#ff0000', '#808080'][Math.floor(column / 3)],
        ...(kind === 'individual' ? { shape: ['circle', 'square', 'triangle-up'][Math.floor(column / 3)] } : {})
      }]))
    } };
    const metadata = { title: imported.prismStyle.title, type: 'box', uiState: null };
    const proof = await window.Shared.prismDocument.createSavebackProof(baselinePayload, {}, metadata);
    const zip = extension === 'prism' ? await window.JSZip.loadAsync(bytes) : null;
    const graph = zip
      ? await zip.file(`graphs/${imported.prismSourceBinding.graphId}/data.bin`).async('uint8array')
      : window.Shared.pzfxTransport.open(bytes).readGraph(imported.prismSourceBinding.graphId);
    proof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(graph);
    const payload = JSON.parse(JSON.stringify(baselinePayload));
    const tab = { id: 'grouped-style', ...metadata, payload, layout: {} };
    const options = {
      sourceBytes: bytes,
      descriptor: { sourceFormat: extension, baselineHash: await window.Shared.prismDocument.sha256(bytes) },
      bindings: [{ tab, binding: { ...imported.prismSourceBinding, component: 'box', savebackProof: proof } }]
    };
    payload.config[collection][3].fill = '#00ff00';
    const conflict = await window.Shared.prismWriter.preflight(options);
    expect(conflict.available).toBe(false);
    payload.config[collection][4].fill = payload.config[collection][5].fill = '#00ff00';
    if (kind === 'individual') for (const column of [3, 4, 5]) payload.config.pointStyles[column].shape = 'triangle-down';
    const saved = await window.Shared.prismWriter.preflight(options);
    expect(saved.available).toBe(true);
    const reopened = await importPrismBuffer(saved.candidateBytes, name);
    const styles = reopened.prismStyle.seriesStyles;
    expect(styles.map(style => kind === 'individual' ? style.symbolColor.hex : style.fillColor.hex))
      .toEqual(kind === 'individual' ? ['#000000', '#00ff00', '#000000'] : ['#0000ff', '#00ff00', '#808080']);
    if (kind === 'individual') expect(styles.map(style => style.shape)).toEqual(['circle', 'triangle-down', 'triangle-up']);
    expect(reopened.prismStyle.legendVisible).toBe(true);
    expect(reopened.importedRows).toEqual(imported.importedRows);
  });

  test('Column Line and Box keep one native table with different reversible cell coordinates', async () => {
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/linked/testline.prism'));
    const inspection = await importPrismBuffer(bytes, 'testline.prism', {}, { inspectPrismOnly: true });
    const results = [];
    for (const view of inspection.prismImportViews) {
      results.push(await importPrismBuffer(bytes, 'testline.prism', {}, {
        prismTableId: view.tableId, prismGraphId: view.graphId, suppressPrismBatch: true
      }));
    }
    const line = results.find(result => result.prismMeta.component === 'line');
    const box = results.find(result => result.prismMeta.component === 'box');
    expect(line.prismSourceTable.data).toEqual(box.prismSourceTable.data);
    expect(line.importedRows[1]).toEqual(['', '3.4', '2.3', '4.2']);
    expect(line.prismSourceTable.projection.cells[1]).toEqual([null, 3, 4, 5]);
    expect(box.prismSourceTable.projection.cells[1]).toEqual([3, 4, 5]);
    expect(line.prismStyle.legendVisible).toBe(false);
  });

  test('PZFX Column Line and Box retain distinct graph locators on one source table', async () => {
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/linked/testline.pzfx'));
    const inspection = await importPrismBuffer(bytes, 'testline.pzfx', {}, { inspectPrismOnly: true });
    expect(inspection.prismImportViews.map(view => view.prismMeta.component).sort()).toEqual(['box', 'line']);
    const views = [];
    for (const view of inspection.prismImportViews) {
      views.push(await importPrismBuffer(bytes, 'testline.pzfx', {}, {
        prismTableId: view.tableId, prismGraphId: view.graphId, suppressPrismBatch: true
      }));
    }
    expect(views[0].prismSourceTable.data).toEqual(views[1].prismSourceTable.data);
    expect(views.map(view => view.prismSourceBinding.graphId)).toEqual(expect.arrayContaining(
      inspection.prismImportViews.map(view => view.graphId)
    ));
    const project = require('../../js/shared/pzfxTransport.js').open(bytes);
    expect(views.every(view => project.readGraph(view.prismSourceBinding.graphId).length > 0)).toBe(true);
  });
  test.each(['plain', 'quoted-bom'])('Column Line preserves blank observation slots for implicit X coordinates (%s)', async format => {
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/linked/testline.prism'));
    const zip = await window.JSZip.loadAsync(bytes);
    const inspection = await importPrismBuffer(bytes, 'testline.prism', {}, { inspectPrismOnly: true });
    const view = inspection.prismImportViews.find(item => item.prismMeta.component === 'line');
    const sheet = JSON.parse(await zip.file(`data/sheets/${view.tableId}/sheet.json`).async('string'));
    const csvPath = `data/tables/${sheet.table.uid}/data.csv`;
    const rows = (await zip.file(csvPath).async('string')).trimEnd().split(/\r?\n/);
    rows[2] = ',,';
    const csv = format === 'quoted-bom'
      ? '\uFEFF' + rows.map(row => row.split(',').map(cell => '"' + cell.replace(/"/g, '""') + '"').join(',')).join('\r\n')
      : rows.join('\n') + '\n';
    zip.file(csvPath, csv);
    const result = await importPrismBuffer(await zip.generateAsync({ type: 'uint8array' }), 'testline.prism', {}, {
      prismTableId: view.tableId, prismGraphId: view.graphId, suppressPrismBatch: true
    });
    expect(result.importedRows).toHaveLength(6);
    expect(result.importedRows[3]).toEqual(['', '', '', '']);
    expect(result.importedRows[4]).toEqual(['', '3.9', '3.1', '6.4']);
  });

  test('associates explicitly selected graph views that plot only part of a source table', () => {
    const prismBinary = require('../../js/shared/prismBinary.js');
    const table = { dataSets: ['y-a', 'y-b', 'y-c'], xDataSet: 'x' };
    const subset = { id: 'graph-subset', inputDataSets: ['y-c', 'y-a'] };
    const otherTable = { id: 'graph-mixed', inputDataSets: ['y-a', 'foreign-y'] };

    expect(prismBinary.selectGraphForTable(table, [subset], 'graph-subset')).toBe(subset);
    expect(prismBinary.selectGraphForTable(table, [subset, { id: 'graph-other', inputDataSets: ['y-b'] }])).toBeNull();
    expect(prismBinary.selectGraphForTable(table, [otherTable], 'graph-mixed')).toBeNull();
  });

  test('keeps native graph inputs and all source-table owners in one identity result', async () => {
    const prismSourceModel = require('../../js/shared/prismSourceModel.js');
    const files = new Map([
      ['data/sheets/sheet-a/sheet.json', {
        uid: 'sheet-a', table: { uid: 'table-a', dataSets: ['dataset-a'] }
      }],
      ['data/sheets/sheet-b/sheet.json', {
        uid: 'sheet-b', table: { uid: 'table-b', dataSets: ['dataset-b'] }
      }],
      ['data/sets/dataset-a.json', { uid: 'dataset-a', fenID: 10, title: 'A' }],
      ['data/sets/dataset-b.json', { uid: 'dataset-b', fenID: 20, title: 'B' }],
      ['graphs/graph-mixed/sheet.json', {
        uid: 'graph-mixed', inputDataSets: [
          { uid: 'dataset-a' }, { uid: 'dataset-b' }, { uid: 'dataset-a' }
        ]
      }]
    ]);
    const index = await prismSourceModel.buildModernIndex({
      sourceHash: 'source-hash',
      document: { sheets: { data: ['sheet-a', 'sheet-b'], graphs: ['graph-mixed'] } },
      readJson: async entry => files.get(entry) || null
    });
    const resolution = prismSourceModel.resolveGraphInputs(index, 'graph-mixed');

    expect(resolution.orderedDatasetUids).toEqual(['dataset-a', 'dataset-b', 'dataset-a']);
    expect(resolution.sourceTableOwners).toEqual(['table-a', 'table-b']);
    expect(resolution.inputs.map(input => input.sourceEvidence)).toEqual([
      'native-id', 'native-id', 'native-id'
    ]);
  });

  test('resolves native sheet title overrides per document without changing source metadata', async () => {
    const source = require('../../js/shared/prismSourceModel.js');
    const sheet = {uid:'sheet-a', title:'Stored table', table:{uid:'table-a',dataSets:[]}};
    const graph = {uid:'graph-a',title:'Stored graph',inputDataSets:[]};
    const files = new Map([['data/sheets/sheet-a/sheet.json',sheet],['graphs/graph-a/sheet.json',graph]]);
    const document = {sheets:{data:['sheet-a'],graphs:['graph-a']},
      sheetAttributesMap:{'sheet-a':{title:'Native table'},'graph-a':{title:'Native graph'}}};
    const first = await source.buildModernIndex({document,readJson:async name=>files.get(name)});
    const second = await source.buildModernIndex({document:{...document,sheetAttributesMap:{'graph-a':{title:''}}},
      readJson:async name=>files.get(name)});
    expect(first.sheetsByUid.get('sheet-a').title).toBe('Native table');
    expect(first.graphsByUidOrLocator.get('graph-a').title).toBe('Native graph');
    expect(second.sheetsByUid.get('sheet-a').title).toBe('Stored table');
    expect(second.graphsByUidOrLocator.get('graph-a').title).toBe('');
    expect(first.graphsByUidOrLocator.get('graph-a').raw.title).toBe('Stored graph');
    expect(sheet.title).toBe('Stored table');
    expect(graph.title).toBe('Stored graph');
  });

  test.each([
    ['Box','controlled/individual-baseline-boxplot.prism'],
    ['Line','controlled/line-graph.prism'],
    ['Pie','parts-of-whole/pie.prism']
  ])('imports effective %s graph/table sheet names while preserving plot text', async (family, fixture) => {
    const bytes=fs.readFileSync(path.join(__dirname,'../fixtures/prism-binary/v10',fixture));
    const before=await importPrismBuffer(bytes,path.basename(fixture),{},{inspectPrismOnly:true});
    const original=before.prismImportViews.find(view=>view.prismMeta?.supported!==false);
    expect(original).toBeDefined();
    const zip=await global.JSZip.loadAsync(bytes);
    const document=JSON.parse(await zip.file('document.json').async('string'));
    document.sheetAttributesMap={...document.sheetAttributesMap,
      [original.graphId]:{...document.sheetAttributesMap?.[original.graphId],title:`Native ${family} navigator`},
      [original.tableId]:{...document.sheetAttributesMap?.[original.tableId],title:`Native ${family} table`}};
    zip.file('document.json',JSON.stringify(document));
    const renamedBytes=await zip.generateAsync({type:'uint8array'});
    const after=await importPrismBuffer(renamedBytes,path.basename(fixture),{},
      {inspectPrismOnly:true});
    const view=after.prismImportViews.find(item=>item.graphId===original.graphId);
    expect(view.title).toBe(`Native ${family} navigator`);
    expect(after.prismTables.find(item=>item.id===original.tableId).title).toBe(`Native ${family} table`);
    expect(view.tableId).toBe(original.tableId);
    const selection={prismTableId:original.tableId,prismGraphId:original.graphId,suppressPrismBatch:true};
    const originalImport=await importPrismBuffer(bytes,path.basename(fixture),{},selection);
    const renamedImport=await importPrismBuffer(renamedBytes,path.basename(fixture),{},selection);
    expect(typeof originalImport.prismStyle.title).toBe('string');
    expect(renamedImport.prismStyle.title).toBe(originalImport.prismStyle.title);
    expect(renamedImport.importedRows).toEqual(originalImport.importedRows);
  });

  test('keeps JSON variable references separate from native PCFF plot positions and traces analysis-result ownership', async () => {
    const source = require('../../js/shared/prismSourceModel.js');
    const sourceIds=['dose','response','size','group'];
    const resultIds=['predicted-x','predicted-y'];
    const files=new Map();
    const add=(id,ids)=>{
      files.set(`data/sheets/${id}/sheet.json`,{uid:id,table:{uid:`${id}-table`,format:'multivariable',dataFormat:'y_single',dataSets:ids}});
      ids.forEach(uid=>files.set(`data/sets/${uid}.json`,{uid,'@class':'VariableDataSet',currentType:uid==='group'?'categorical':'continuous'}));
    };
    add('entered',sourceIds);add('derived',resultIds);add('other',['unrelated']);
    files.set('analyses/fit/sheet.json',{uid:'fit',inputSheets:['entered'],inputDataSets:sourceIds,resultSheets:[{uid:'fit-result'}]});
    files.set('analyses/fit/result_sheets/fit-result.json',{uid:'fit-result',dataSheet:'derived'});
    const graph=(id,sheet,x,y,extra={})=>({uid:id,graph:{'@class':'MVGraph',dataSheet:sheet,xVariables:[x],yVariables:[y],gdoSettings:{symbols:{'@class':'BubblesFigure::Settings',...extra}}}});
    const bubble=graph('bubble','entered','dose','response',{sizeVariable:'size',colorVariable:'group'});
    const fit=graph('fit-graph','derived','predicted-x','predicted-y');
    const repeated=graph('repeated','entered','dose','response',{colorVariable:'dose'});
    const conflict=graph('conflict','entered','dose','unrelated');
    const missing=graph('missing','absent','dose','response');
    const unknown=graph('unknown','entered','dose','response',{shapeVariable:'group'});
    const mixed={...graph('mixed','entered','dose','response'),inputDataSets:['dose']};
    const duplicate=graph('duplicate','entered','dose','response');duplicate.graph.xVariables.push('dose');
    const orphan=graph('orphan','other','unrelated','unrelated');
    const graphs=[bubble,fit,repeated,conflict,missing,unknown,mixed,duplicate,orphan];
    graphs.forEach(g=>files.set(`graphs/${g.uid}/sheet.json`,g));
    const index=await source.buildModernIndex({document:{sheets:{data:['entered'],graphs:graphs.map(g=>g.uid),analyses:['fit']}},
      additionalDataSheetIds:['derived','other'],readJson:async name=>files.get(name)||null});
    const record=index.graphsByUidOrLocator.get('bubble');
    expect(record.inputRefs).toEqual([]);
    expect(record.variableBinding).toMatchObject({status:'verified',sheetUid:'entered',tableUid:'entered-table'});
    expect(record.variableBinding.references.map(ref=>[ref.uid,ref.role])).toEqual([['dose','x'],['response','y'],['size','size'],['group','color']]);
    expect(source.resolveGraphLineage(index,'bubble')).toMatchObject({status:'source',sourceTableOwners:['entered-table'],analysisUids:[]});
    expect(source.resolveGraphPlotOccurrences(index,'bubble')).toMatchObject({status:'unavailable',occurrences:[]});
    expect(source.resolveGraphInputs(index,'bubble').status).toBe('unresolved');
    expect(source.resolveGraphLineage(index,'fit-graph')).toMatchObject({status:'analysis-derived',sourceTableOwners:['entered-table'],analysisUids:['fit']});
    expect(source.resolveGraphLineage(index,'repeated').inputs.map(ref=>[ref.datasetUid,ref.variableRole])).toEqual([['dose','x'],['response','y'],['dose','color']]);
    for(const id of ['conflict','missing','unknown','mixed','duplicate']){
      expect(index.graphsByUidOrLocator.get(id).variableBinding.status).toBe('unresolved');
      expect(source.resolveGraphLineage(index,id)).toMatchObject({status:'unresolved',sourceTableOwners:[]});
    }
    expect(source.resolveGraphInputs(index,'mixed').status).toBe('unresolved');
    expect(source.resolveGraphRecordInputs(null,mixed)).toBeNull();
    expect(source.resolveGraphLineage(index,'orphan').status).toBe('unresolved');
    expect(source.dependencyImpact(index,{datasetIds:['group']}).graphIds).toEqual(expect.arrayContaining(['bubble','fit-graph']));
    expect(source.dependencyImpact(index,{datasetIds:['unrelated']}).graphIds).toContain('conflict');
    expect(source.dependencyImpact(index,{analysisIds:['fit']}).graphIds).toContain('fit-graph');
    expect(source.supportsEditableSourceFormat('multivariable','y_single')).toBe(false);
    expect(source.supportsEditableSourceFormat('multiple_variables','y_single')).toBe(false);
    expect(bubble.graph.xVariables).toEqual(['dose']);
  });

  const variableWitness = process.env.GRAPHITIX_PRISM_VARIABLE_WITNESS;
  privateWitnessTest(test, 'GRAPHITIX_PRISM_VARIABLE_WITNESS', 'file', PRIVATE_WITNESS_REASON)('retains the actual categorical variable values and complete native graph role references', async () => {
    const result=await importPrismBuffer(fs.readFileSync(variableWitness),'Multiple-variables.prism',{}, {inspectPrismOnly:true});
    const view=result.prismNativeTableViews[0];
    expect(view).toMatchObject({tableType:'multiple_variables',readOnly:true,supported:false});
    expect(view.physicalColumns.map(column=>[column.title,column.variableType])).toEqual([['Dose','continuous'],['Response','continuous'],['Size','continuous'],['Group','categorical']]);
    expect(view.physicalRows[0]).toEqual(['1','3','12','Control']);
    expect(view.physicalRows[9]).toEqual(['5','16','51','Treatment']);
    const group=view.nativeDataSets.find(dataset=>dataset.title==='Group');
    expect(group.info.categories.map(category=>[category.id,category.name,category.usageCount])).toEqual([[0,'Control',5],[1,'Treatment',5]]);
    const graph=result.prismNativeGraphInventory[0];
    expect(graph).toMatchObject({nativeFamily:'multivariable',sourceStatus:'source',sourceTableOwners:[view.tableUid],plotBindingStatus:'unavailable',plotIds:[]});
    expect(graph.variableBinding.references.map(ref=>ref.role)).toEqual(['x','y','color','size']);
    expect(result.prismWorkspaceImport.views.every(item=>item.prismMeta.supported===false)).toBe(true);
    expect(result.prismWorkspaceImport.nativeTableViews).toHaveLength(1);
  });

  test('normalizes alternate object-shaped native graph references at the source boundary', async () => {
    const prismSourceModel = require('../../js/shared/prismSourceModel.js');
    const files = new Map([
      ['data/sheets/sheet-a/sheet.json', {
        uid: 'sheet-a', table: { uid: 'table-a', dataSets: ['dataset-a'] }
      }],
      ['data/sets/dataset-a.json', { uid: 'dataset-a', fenID: 10, title: 'A' }],
      ['graphs/graph-object-ref/sheet.json', {
        uid: 'graph-object-ref', inputDataSets: [{ datasetUid: 'dataset-a' }]
      }]
    ]);
    const index = await prismSourceModel.buildModernIndex({
      document: { sheets: { data: ['sheet-a'], graphs: ['graph-object-ref'] } },
      readJson: async entry => files.get(entry) || null
    });

    expect(prismSourceModel.resolveGraphInputs(index, 'graph-object-ref').orderedDatasetUids)
      .toEqual(['dataset-a']);
  });

  test('keeps decoded native plot identity beside repeated graph dataset inputs', async () => {
    const prismSourceModel = require('../../js/shared/prismSourceModel.js');
    const files = new Map([
      ['data/sheets/sheet-a/sheet.json', {
        uid: 'sheet-a', table: { uid: 'table-a', dataSets: ['dataset-a'] }
      }],
      ['data/sets/dataset-a.json', { uid: 'dataset-a', fenID: 10, title: 'A' }],
      ['graphs/graph-repeated/sheet.json', {
        uid: 'graph-repeated', inputDataSets: ['dataset-a', 'dataset-a']
      }]
    ]);
    const index = await prismSourceModel.buildModernIndex({
      document: { sheets: { data: ['sheet-a'], graphs: ['graph-repeated'] } },
      readJson: async entry => files.get(entry) || null,
      readBinaryInfo: async () => ({
        seriesStyles: [
          { dataSetIndex: 0, plotObjectId: 0 },
          { dataSetIndex: 1, plotObjectId: 29 }
        ]
      })
    });

    const resolution = prismSourceModel.resolveGraphInputs(index, 'graph-repeated');
    expect(resolution.inputs.map(input => input.plotId)).toEqual(['0', '29']);
    expect(resolution.orderedDatasetUids).toEqual(['dataset-a', 'dataset-a']);
    expect(index.referenceEdges.filter(edge => edge.from === 'graph-repeated')
      .map(edge => edge.plotId)).toEqual(['0', '29']);
    expect(prismSourceModel.plotIdsFromBinaryInfo({
      seriesStyles: [{ dataSetIndex: 0, plotObjectId: 0 }, { dataSetIndex: 1, plotObjectId: 29 }]
    }, 3)).toEqual(['0', '29', null]);
  });

  test('retains every native style record when one dataset is plotted twice', () => {
    const project = window.Shared.tableImport.projectPrismNativePlotStyles;
    const nativeStyles = project({
      seriesStyles: [
        { dataSetIndex: 0, plotObjectId: 0, symbolColor: { hex: '#ff0000' } },
        { dataSetIndex: 1, plotObjectId: 29, symbolColor: { hex: '#0000ff' } }
      ]
    }, {
      inputDataSets: ['dataset-a', 'dataset-a'],
      inputDataSetTitles: ['A', 'A']
    });

    expect(nativeStyles.map(item => [item.plotObjectId, item.graphDataSetId]))
      .toEqual([[0, 'dataset-a'], [29, 'dataset-a']]);
    expect(nativeStyles.map(item => item.style.symbolColor.hex))
      .toEqual(['#ff0000', '#0000ff']);
  });

  test('does not guess plot ownership for mixed repeated inputs without native ordering evidence', () => {
    const project = window.Shared.tableImport.projectPrismNativePlotStyles;
    const nativeStyles = project({
      seriesStyles: [
        { dataSetIndex: 0, plotObjectId: 0 },
        { dataSetIndex: 1, plotObjectId: 29 }
      ]
    }, {
      inputDataSets: ['dataset-a', 'dataset-a', 'dataset-b'],
      inputDataSetTitles: ['A', 'A', 'B']
    });
    expect(nativeStyles.map(item => [item.plotObjectId, item.graphDataSetId]))
      .toEqual([[0, null], [29, null]]);
  });

  test('retains the graph descriptor when optional binary identity cannot be read', async () => {
    const prismSourceModel = require('../../js/shared/prismSourceModel.js');
    const index = await prismSourceModel.buildModernIndex({
      document: { sheets: { graphs: ['graph-bad'] } },
      graphs: new Map([['graph-bad', { uid: 'graph-bad', inputDataSets: [] }]]),
      readBinaryInfo: async () => { throw new Error('unsupported graph binary'); }
    });

    expect(index.graphsByUidOrLocator.get('graph-bad')).toEqual(expect.objectContaining({ uid: 'graph-bad' }));
    expect(index.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'graph-binary-read-failed', graphUid: 'graph-bad' })
    ]));
  });

  test('builds opaque analysis lineage and recursively marks native results stale', async () => {
    const prismSourceModel = require('../../js/shared/prismSourceModel.js');
    const files = new Map([
      ['data/sheets/sheet-a/sheet.json', {
        uid: 'sheet-a', table: { uid: 'table-a', dataSets: ['dataset-a'] }
      }],
      ['data/sheets/result-sheet/sheet.json', {
        uid: 'result-sheet', table: { uid: 'result-table', format: 'view', dataFormat: 'y_single',
          dataSets: ['dataset-result'] }
      }],
      ['data/sets/dataset-a.json', { uid: 'dataset-a', fenID: 10, title: 'A' }],
      ['data/sets/dataset-result.json', { uid: 'dataset-result', fenID: 11, title: 'Result' }],
      ['analyses/analysis-1/sheet.json', {
        uid: 'analysis-1', analysisClass: 'UNKNOWN_NATIVE_ANALYSIS', inputSheets: ['sheet-a'],
        inputDataSets: ['dataset-a'], resultSheets: [{ uid: 'view-1', idx: 0, title: 'Native result' }]
      }],
      ['analyses/analysis-1/parameters.json', {
        $id: 'analyses/native/parameters.schema.json', content: { experimentalDesign: 'OPAQUE' }
      }],
      ['analyses/analysis-1/results.json', { content: { status: { error: 'VALID' } } }],
      ['analyses/analysis-1/result_sheets/view-1.json', {
        uid: 'view-1', dataSheet: 'result-sheet'
      }],
      ['graphs/graph-mixed/sheet.json', {
        uid: 'graph-mixed', inputDataSets: ['dataset-a', 'dataset-result']
      }]
    ]);
    const index = await prismSourceModel.buildModernIndex({
      sourceHash: 'analysis-source',
      document: { sheets: { data: ['sheet-a'], graphs: ['graph-mixed'], analyses: ['analysis-1'] } },
      readJson: async entry => files.get(entry) || null
    });
    const analysis = index.analysesByUid.get('analysis-1');
    expect(analysis).toMatchObject({ analysisClass: 'UNKNOWN_NATIVE_ANALYSIS',
      parameterSchema: 'analyses/native/parameters.schema.json', resultProvenance: 'opaque-native-source-only',
      inputDatasetUids: ['dataset-a'], resultDatasetUids: ['dataset-result'],
      resultViewUids: ['view-1'] });
    expect(analysis.observedInputHash).toMatch(/^fnv1a-/);
    const resolution = prismSourceModel.resolveGraphInputs(index, 'graph-mixed');
    expect(resolution.inputs.map(input => input.role)).toEqual(['source', 'derived']);
    const impact = prismSourceModel.dependencyImpact(index, { datasetIds: ['dataset-a'] });
    expect(impact.potentiallyStaleAnalysisIds).toEqual(['analysis-1']);
    expect(impact.invalidatedResultViewIds).toEqual(['view-1']);
    expect(impact.invalidatedDatasetIds).toEqual(['dataset-result']);
    expect(impact.graphIds).toEqual(['graph-mixed']);
    expect(prismSourceModel.dependencyImpact(index, { analysisIds: ['analysis-1'] }).graphIds)
      .toEqual(['graph-mixed']);
  });

  test('propagates seeded analysis invalidation through downstream consumers in any order', () => {
    const model = require('../../js/shared/prismSourceModel.js');
    const index = { analysesByUid: new Map([
      ['fit', { inputDatasetUids: ['transformed'], resultDatasetUids: ['curve'], resultViewUids: ['fit-view'] }],
      ['transform', { inputDatasetUids: ['source'], resultDatasetUids: ['transformed'], resultViewUids: ['transform-view'] }]
    ]) };
    for (const changes of [{ analysisIds: ['transform'] }, { datasetIds: ['source'] }]) {
      const impact = model.dependencyImpact(index, changes);
      expect(impact.potentiallyStaleAnalysisIds).toEqual(['transform', 'fit']);
      expect(impact.invalidatedDatasetIds).toEqual(['transformed', 'curve']);
      expect(impact.invalidatedResultViewIds).toEqual(['transform-view', 'fit-view']);
    }
  });

  test('retains the full native analysis descriptor for later projection', async () => {
    const prismAnalyses = require('../../js/shared/prismAnalyses.js');
    const files = new Map([
      ['analyses/a/sheet.json', { uid: 'a', title: 'Saved analysis', analysisClass: 'UNKNOWN',
        inputSheets: ['sheet-a'], inputDataSets: [{ uid: 'dataset-a' }], resultSheets: [{ uid: 'view-a' }] }],
      ['analyses/a/parameters.json', { $id: 'analyses/opaque/parameters.schema.json',
        content: { experimentalDesign: 'OPAQUE', options: { custom: true } } }],
      ['analyses/a/results.json', { content: { statistic: { value: 4.2 } } }],
      ['analyses/a/result_sheets/view-a.json', { uid: 'view-a', dataSheet: 'result-sheet' }]
    ]);
    const definitions = await prismAnalyses.discover({
      document: { sheets: { analyses: ['a'] } },
      sourceSheets: new Map([['sheet-a', { table: { format: 'column', dataSets: ['dataset-a'] } }]]),
      readJson: async entry => files.get(entry) || null
    });
    expect(definitions[0]).toMatchObject({ id: 'a', status: 'unsupported',
      nativeDescriptor: {
        sheet: { analysisClass: 'UNKNOWN' },
        parameters: { content: { options: { custom: true } } },
        resultViews: [{ uid: 'view-a', dataSheet: 'result-sheet' }],
        source: {
          sourceHash: '',
          sheet: 'analyses/a/sheet.json',
          parameters: 'analyses/a/parameters.json',
          results: 'analyses/a/results.json',
          resultViews: ['analyses/a/result_sheets/view-a.json']
        }
      } });
    const bridge = prismAnalyses.createNativeAnalysisBridge(definitions[0]);
    expect(bridge.nativeDescriptor).toMatchObject({
      sheet: definitions[0].nativeDescriptor.sheet,
      parameters: definitions[0].nativeDescriptor.parameters,
      source: definitions[0].nativeDescriptor.source,
      resultViews: [expect.objectContaining({ uid: 'view-a', dataSheet: 'result-sheet' })]
    });
    expect(bridge.nativeDescriptor).not.toHaveProperty('results');
    expect(bridge).not.toHaveProperty('resultFields');
    expect(bridge).not.toHaveProperty('nativeResultStatus');
  });

  test('retains a native multi-table graph as an explicit unsupported projection', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'linked', 'testline.prism'));
    const zip = await global.JSZip.loadAsync(source);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const sourceSheetId = documentModel.sheets.data[0];
    const sourceSheet = JSON.parse(await zip.file(`data/sheets/${sourceSheetId}/sheet.json`).async('string'));
    const sourceTable = sourceSheet.table;
    const sourceDatasetId = sourceTable.dataSets[0];
    const sourceDataset = JSON.parse(await zip.file(`data/sets/${sourceDatasetId}.json`).async('string'));
    const foreignSheetId = 'GraphitixForeignSheet';
    const foreignTableId = 'GraphitixForeignTable';
    const foreignDatasetId = 'GraphitixForeignDataset';
    zip.file(`data/sets/${foreignDatasetId}.json`, JSON.stringify({
      ...sourceDataset, uid: foreignDatasetId, fenID: 99, title: 'Foreign'
    }));
    zip.file(`data/tables/${foreignTableId}/data.csv`,
      await zip.file(`data/tables/${sourceTable.uid}/data.csv`).async('string'));
    zip.file(`data/sheets/${foreignSheetId}/sheet.json`, JSON.stringify({
      ...sourceSheet, uid: foreignSheetId, title: 'Foreign table',
      table: { ...sourceTable, uid: foreignTableId, dataSets: [foreignDatasetId] }
    }));
    documentModel.sheets.data.push(foreignSheetId);
    const graphId = documentModel.sheets.graphs[0];
    const graphPath = `graphs/${graphId}/sheet.json`;
    const graph = JSON.parse(await zip.file(graphPath).async('string'));
    graph.inputDataSets = [...graph.inputDataSets, foreignDatasetId];
    zip.file(graphPath, JSON.stringify(graph));
    zip.file('document.json', JSON.stringify(documentModel));

    const index = await importPrismBuffer(await zip.generateAsync({ type: 'uint8array' }),
      'multi-source.prism', {}, { inspectPrismOnly: true });
    const views = index.prismImportViews.filter(item => item.graphId === graphId);
    expect(views).toHaveLength(1);
    const owners = [sourceTable.uid, foreignTableId].sort();
    expect(views[0]).toMatchObject({
      tableId: '',
      graphDataSetIds: expect.arrayContaining([foreignDatasetId]),
      prismMeta: {
        supported: false,
        nativeLineageStatus: 'multi-source',
        unsupportedReason: expect.stringMatching(/multiple source tables/)
      }
    });
    expect(views[0].sourceTableOwners.slice().sort()).toEqual(owners);
    expect(views[0].prismMeta.nativeSourceTableOwners.slice().sort()).toEqual(owners);
  });

  test('indexes PZFX template locators with native column identity and multiplicity', () => {
    const prismSourceModel = require('../../js/shared/prismSourceModel.js');
    const index = prismSourceModel.buildPzfxIndex({
      sourceHash: 'pzfx-hash',
      tableDescriptors: [{ id: 'table-a', dataSets: [
        { uid: 'table-a:Y1', fenID: 0, title: 'A' },
        { uid: 'table-a:Y2', fenID: 1, title: 'B' }
      ] }],
      templateInfos: [
        { sourceLocator: 'pzfx-template:0:graph:0', sourceAssociation: {
          status: 'matched', tableId: 'table-a', columnIndices: [1, 0, 1]
        } },
        { sourceLocator: 'pzfx-template:0:graph:1', sourceAssociation: {
          status: 'matched', tableId: 'table-a', columnIndices: [0]
        } }
      ]
    });
    const resolution = prismSourceModel.resolveGraphInputs(index, 'pzfx-template:0:graph:0');

    expect(resolution.orderedDatasetUids).toEqual(['table-a:Y2', 'table-a:Y1', 'table-a:Y2']);
    expect(resolution.sourceTableOwners).toEqual(['table-a']);
    expect(resolution.inputs.map(input => input.fenId)).toEqual([1, 0, 1]);
  });

  test('fails closed on native FEN collisions and unknown graph inputs', async () => {
    const prismSourceModel = require('../../js/shared/prismSourceModel.js');
    const files = new Map([
      ['data/sheets/sheet-a/sheet.json', {
        uid: 'sheet-a', table: { uid: 'table-a', dataSets: ['dataset-a'] }
      }],
      ['data/sheets/sheet-b/sheet.json', {
        uid: 'sheet-b', table: { uid: 'table-b', dataSets: ['dataset-b'] }
      }],
      ['data/sets/dataset-a.json', { uid: 'dataset-a', fenID: 7 }],
      ['data/sets/dataset-b.json', { uid: 'dataset-b', fenID: 7 }],
      ['graphs/graph-unknown/sheet.json', {
        uid: 'graph-unknown', inputDataSets: ['dataset-a', 'missing-dataset']
      }]
    ]);
    const index = await prismSourceModel.buildModernIndex({
      document: { sheets: { data: ['sheet-a', 'sheet-b'], graphs: ['graph-unknown'] } },
      readJson: async entry => files.get(entry) || null
    });
    const resolution = prismSourceModel.resolveGraphInputs(index, 'graph-unknown');

    expect(index.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'fen-id-collision', fenID: 7 })
    ]));
    expect(resolution.unknownInputIndexes).toEqual([1]);
    expect(resolution.inputs[1]).toMatchObject({ datasetUid: 'missing-dataset', role: 'unknown', sourceEvidence: 'unresolved' });
  });

  test('decodes graph-local object mirrors without assigning display units', async () => {
    const bytes = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'controlled', 'line-graph.prism'));
    const zip = await global.JSZip.loadAsync(bytes);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const graphId = documentModel.sheets.graphs[0];
    const reader = require('../../js/shared/prismBinary.js');
    const outer = reader.parseOuter(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const tree = reader.extractGraphObjectTree(outer);
    const expanded = tree.objects.filter(object => object.profile?.startsWith('expanded-'));
    const short = tree.objects.filter(object => object.profile?.startsWith('short-'));

    expect(tree.objects.length).toBeGreaterThan(0);
    expect(expanded.length).toBeGreaterThan(0);
    expect(expanded.every(object => object.geometry?.unit === 'unknown-native-integers')).toBe(true);
    expect(expanded.every(object => object.mirror?.coordinateMatch && object.mirror?.stateMatch)).toBe(true);
    expect(short.every(object => object.geometry === null)).toBe(true);
  });

  test('keeps short object profiles opaque and rejects a bad expanded mirror', () => {
    const reader = require('../../js/shared/prismBinary.js');
    const record = (type, payload, children = []) => {
      const header = Buffer.alloc(6);
      header.writeUInt16LE(type, 0);
      header.writeUInt32LE(payload.length, 2);
      if((type & 0x8000) === 0) return Buffer.concat([header, payload]);
      const close = Buffer.alloc(2);
      close.writeUInt16LE((type & 0x3fff) | 0x4000, 0);
      return Buffer.concat([header, payload, ...children, close]);
    };
    const object = (childSize, mismatch = false) => {
      const parent = Buffer.alloc(30);
      const child = Buffer.alloc(childSize);
      const coordinates = Array.from({ length: 12 }, (_, index) => index - 6);
      coordinates.forEach((value, index) => parent.writeInt16LE(value, 2 + index * 2));
      parent.writeUInt16LE(0x1234, 28);
      if(childSize >= 210){
        coordinates.forEach((value, index) => child.writeInt32LE(value + (mismatch && index === 3 ? 1 : 0), 162 + index * 4));
        child.writeUInt16LE(0x1234, 36);
      }
      return record(0x8020, parent, [record(0x00db, child)]);
    };
    const bytes = Buffer.concat([Buffer.from('PCFFGRA4'), record(0x8001, Buffer.alloc(0), [
      record(0x8012, Buffer.alloc(0), [object(12), object(150), object(210, true)]),
      record(0x8012, Buffer.alloc(0), [object(210)])
    ])]);
    const tree = reader.extractGraphObjectTree(reader.parseOuter(bytes));

    expect(tree.objects.map(object => object.profile)).toEqual([
      'short-12', 'short-150', 'expanded-210', 'expanded-210'
    ]);
    expect(tree.objects.slice(0, 2).every(object => object.geometry === null)).toBe(true);
    expect(tree.objects[2].geometry).toBeNull();
    expect(new Set(tree.objects.map(object => object.graphOffset)).size).toBe(2);
    expect(tree.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'coordinate-mirror-mismatch' })
    ]));
  });

  test('keeps axis domains ID-driven when the valid segment start differs', async () => {
    const bytes = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'controlled', 'axis-height-6cm.prism'));
    const zip = await global.JSZip.loadAsync(bytes);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const reader = require('../../js/shared/prismBinary.js');
    let outer;
    for(const graphId of documentModel.sheets.graphs){
      const candidate = reader.parseOuter(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
      if(reader.extractAxes(candidate)?.x?.consistency === 'segment-start-differs'){
        outer = candidate;
        break;
      }
    }
    expect(outer).toBeTruthy();
    const axes = reader.extractAxes(outer);
    const semantics = reader.extractAxisSemantics(outer);

    expect(axes.x).toMatchObject({ min: 0, max: 6.5, segmentMin: 0.5,
      consistency: 'segment-start-differs' });
    expect(semantics.x).toMatchObject({ axisRole: 'x', nativeSegmentIds: expect.any(Array),
      dataExtent: { min: expect.any(Number), max: expect.any(Number) },
      drawnAxisExtent: { min: 0, max: 6.5 }, segmentDomain: { min: 0.5, max: 6.5 } });
  });

  test('preserves contradictory scale mirrors as read-only semantic conflicts', async () => {
    const bytes = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'controlled', 'line-graph.prism'));
    const zip = await global.JSZip.loadAsync(bytes);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const reader = require('../../js/shared/prismBinary.js');
    const original = reader.parseOuter(await zip.file(
      `graphs/${documentModel.sheets.graphs[0]}/data.bin`).async('uint8array'));
    const scale = original.records.find(record => record.type === 0x00a5 && record.size === 68);
    expect(scale).toBeTruthy();
    const corrupted = Buffer.from(original.bytes);
    const data = new DataView(corrupted.buffer, corrupted.byteOffset, corrupted.byteLength);
    const code = data.getUint16(scale.start + 64, true);
    data.setUint16(scale.start + 66, code === 1 ? 2 : 1, true);
    const semantics = reader.extractAxisSemantics(reader.parseOuter(corrupted));

    expect(semantics.x.scale).toMatchObject({ type: 'unknown', provenance: 'conflicting-mirrors',
      writability: 'read-only', conflict: { reason: 'scale-code-mismatch' } });
  });

  test('classifies graph family from compositional evidence', async () => {
    const bytes = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'controlled', 'individual-baseline.prism'));
    const zip = await global.JSZip.loadAsync(bytes);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const reader = require('../../js/shared/prismBinary.js');
    const outer = reader.parseOuter(await zip.file(
      `graphs/${documentModel.sheets.graphs[0]}/data.bin`).async('uint8array'));
    const evidence = reader.extractGraphFamilyEvidence(outer);

    expect(evidence.family).toBe('strip');
    expect(evidence.confidence).toBe('compositional');
    expect(evidence.evidence.objectKinds.length).toBeGreaterThan(0);
    expect(evidence.evidence.columnPresentation).toMatchObject({ graphType: 'strip' });
  });

  test('declares native codec routes without authorizing values or unknown fields', () => {
    const capabilities = require('../../js/shared/prismCapabilities.js');
    expect(capabilities.classifySavePath('/payload/config/axis/strokeWidth')).toMatchObject({
      kind: 'native-candidate', id: 'axis-numeric',
      field: { scope: 'graph', baselineReader: 'readAxisNumericBaseline', writer: 'patchAxisNumericFields' }
    });
    expect(capabilities.classifySavePath('/payload/config/nonexistentStyle')).toMatchObject({
      kind: 'native-meaningful-unwritable'
    });
  });

  test('keeps automatic graph and default axis titles as source text with native visibility', async () => {
    const baseline = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'controlled', 'line-graph.prism'));
    const parsed = await importPrismBuffer(baseline, 'line-graph.prism', {}, {  });
    expect(parsed.prismStyle).toMatchObject({ title: 'Data 1', xLabel: 'Study day', yLabel: 'YTitle' });
    expect(parsed.prismStyle.textObjects.find(item => item.role === 'yLabel'))
      .toMatchObject({ textMode: 'automatic', visible: false });
  });

  test.each([
    ['controlled/line-graph.prism', 'line'],
    ['controlled/scatter-graph.prism', 'scatter']
  ])('keeps source-linked native legend labels bound to the ordinary dataset title in %s', async (fixture, component) => {
    const file = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', fixture);
    const result = await importPrismBuffer(fs.readFileSync(file), path.basename(fixture));
    const sourceLabels = result.prismStyle.seriesLegendLabels.filter(item => item.labelIntent === 'source');
    expect(result.prismMeta.component).toBe(component);
    expect(sourceLabels).toHaveLength(3);
    for (const label of sourceLabels) {
      const style = result.prismStyle.seriesStyles.find(item => item.graphDataSetIndex === label.dataSetIndex);
      expect(style).toBeTruthy();
      expect(style.dataSetTitle).toBe(label.label);
      expect(style).not.toHaveProperty('legendLabel');
    }
    expect(result.prismMeta.prismDatasetPresentation.every(item => !Object.hasOwn(item, 'legendLabel'))).toBe(true);
  });

  test.each([
    ['matched-pzfx/individual-baseline.prism','box'],
    ['controlled/scatter-graph.prism','scatter']
  ])('does not reject repeated native dataset dependencies or shift their visible styles (%s)', async (fixture,component) => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', fixture));
    const baseline = await importPrismBuffer(source, 'original.prism');
    const zip = await global.JSZip.loadAsync(source);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const graphId = documentModel.sheets.graphs[0];
    const graphPath = `graphs/${graphId}/sheet.json`;
    const graph = JSON.parse(await zip.file(graphPath).async('string'));
    graph.inputDataSets.splice(1, 0, graph.inputDataSets[0]);
    zip.file(graphPath, JSON.stringify(graph));
    const parsed = await importPrismBuffer(await zip.generateAsync({ type: 'nodebuffer' }), 'repeated-dependencies.prism', {}, {
      prismGraphId: graphId
    });
    expect(parsed.prismImportViews.every(view => view.prismMeta.supported)).toBe(true);
    expect(parsed.prismMeta.component).toBe(component);
    expect(parsed.prismSourceBinding.viewDatasetIds).toEqual(baseline.prismSourceBinding.viewDatasetIds);
    expect(parsed.importedRows).toEqual(baseline.importedRows);
    const identities = style => style.map(item => ({
      index:item.dataSetIndex, graphIndex:item.graphDataSetIndex, id:item.dataSetId,
      title:item.dataSetTitle,plotId:item.plotObjectId
    }));
    expect(identities(parsed.prismStyle.seriesStyles)).toEqual(identities(baseline.prismStyle.seriesStyles));
    expect(parsed.prismGraphBinary.nativePlotStyles).toEqual(baseline.prismGraphBinary.nativePlotStyles);
  });

  test('selects an available graph when the saved navigation points to a removed graph', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', 'line-graph.prism'));
    const zip = await global.JSZip.loadAsync(source);
    const project = JSON.parse(await zip.file('document.json').async('string'));
    const graphId = project.sheets.graphs[0];
    project.uiSettings = { ...project.uiSettings,
      currentSheets: { ...project.uiSettings?.currentSheets, graph: 'removed-graph' } };
    zip.file('document.json', JSON.stringify(project));
    const parsed = await importPrismBuffer(await zip.generateAsync({ type: 'nodebuffer' }), 'stale-navigation.prism', {}, {

    });
    expect(parsed.prismGraphId).toBe(graphId);
    expect(parsed.prismStyle).toMatchObject({ title: 'Data 1', yLabel: 'YTitle',
      gridStyle: { color: '#000000', transparency: 93.73 } });
  });

  test.each([false, true])('indexes data plots independently of auxiliary plots (active=%s)', async activeReference => {
    const reader = require('../../js/shared/prismBinary.js');
    const record = (type, bytes, children = []) => {
      const header = Buffer.alloc(6); header.writeUInt16LE(type); header.writeUInt32LE(bytes.length, 2);
      if((type & 0x8000) === 0) return Buffer.concat([header, bytes]);
      const close = Buffer.alloc(2); close.writeUInt16LE((type & 0x3fff) | 0x4000);
      return Buffer.concat([header, bytes, ...children, close]);
    };
    const plot = (objectId, sourceId) => {
      const header = Buffer.alloc(144); header.writeUInt16LE(objectId); header.writeUInt16LE(sourceId, 4);
      const style = Buffer.alloc(313); style[34] = 5; style[109] = 5; style[81] = 3;
      [201,209,217,225,229,233].forEach(offset => { style[offset] = 255; style[offset + 3] = 255; });
      return record(0x8028, header, [record(0x009c, style)]);
    };
    const count = activeReference ? 2 : 1;
    const vector = Buffer.alloc(4 + count * 4); vector.writeUInt32LE(count); vector.writeUInt32LE(10, 4);
    const references = Buffer.alloc(2 + count * 12); references.writeUInt16LE(count); references.writeUInt32LE(123, 2);
    if(activeReference){ vector.writeUInt32LE(11, 8); references.writeUInt32LE(0xFFFFFFFD, 14); }
    const bytes = Buffer.concat([Buffer.from('PCFFGRA4'), record(0x8001, Buffer.alloc(0), [
      record(0x8012, Buffer.alloc(0), [record(0x0015, vector), record(0x0016, references),
        plot(11, 0xfffd), plot(10, 123)])
    ])]);
    const parsed = await reader.inspect(bytes);
    expect(parsed.seriesStyles).toHaveLength(count);
    expect(parsed.seriesStyles.find(style => style.dataSetIndex === 0))
      .toMatchObject({ symbolColor: { hex: '#ff0000' }, plotObjectId: 10 });
    expect(parsed.sourceReferences.ids).toEqual([123]);
    expect(parsed.referenceSeriesIndexes).toEqual(activeReference ? [1] : []);
  });

  test('enumerates multiple Prism graph views independently for one source table', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'matched-pzfx', 'individual-baseline.prism'));
    const zip = await global.JSZip.loadAsync(source);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const sourceGraphId = documentModel.sheets.graphs[0];
    const secondGraphId = 'GraphitixSecondView';
    zip.file(`graphs/${secondGraphId}/sheet.json`, await zip.file(`graphs/${sourceGraphId}/sheet.json`).async('string'));
    zip.file(`graphs/${secondGraphId}/data.bin`, await zip.file(`graphs/${sourceGraphId}/data.bin`).async('uint8array'));
    documentModel.sheets.graphs.push(secondGraphId);
    zip.file('document.json', JSON.stringify(documentModel));
    const bytes = await zip.generateAsync({ type: 'nodebuffer' });
    const index = await importPrismBuffer(bytes, 'multiple-graph-views.prism', {}, {
      inspectPrismOnly: true
    });

    expect(index.prismImportViews).toHaveLength(2);
    expect(new Set(index.prismImportViews.map(view => view.graphId)))
      .toEqual(new Set([sourceGraphId, secondGraphId]));
    const batchHandler = jest.fn(async () => ({ status: 'completed' }));
    window.Shared.tableImport.setPrismBatchHandler(batchHandler);
    const rootView = index.prismImportViews[0];
    await importPrismBuffer(bytes, 'multiple-graph-views.prism', {}, {
      prismTableId: rootView.tableId, prismGraphId: rootView.graphId,
      prismBatchRoot: true
    });
    expect(batchHandler).toHaveBeenCalledTimes(1);
    expect(batchHandler.mock.calls[0][1].prismImportViews).toHaveLength(2);
    for(const view of index.prismImportViews){
      const selected = await importPrismBuffer(bytes, 'multiple-graph-views.prism', {}, {
        prismTableId: view.tableId, prismGraphId: view.graphId,
        suppressPrismBatch: true
      });
      expect(selected.prismGraphAssociation).toMatchObject({ status: 'matched', graphSheetId: view.graphId });
      expect(selected.prismStyle.seriesStyles).toHaveLength(3);
    }
  });

  test('imports selected Prism graph datasets as a reversible source-table projection', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'matched-pzfx', 'individual-baseline.prism'));
    const zip = await global.JSZip.loadAsync(source);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const graphId = documentModel.sheets.graphs[0];
    const graphPath = `graphs/${graphId}/sheet.json`;
    const graph = JSON.parse(await zip.file(graphPath).async('string'));
    const allGraphDatasetIds = graph.inputDataSets.slice();
    graph.inputDataSets = [allGraphDatasetIds[2], allGraphDatasetIds[0]];
    zip.file(graphPath, JSON.stringify(graph));
    // Select the same occurrences in the native graph vectors. Changing only
    // the JSON list would leave contradictory source and plot references.
    const binaryPath = `graphs/${graphId}/data.bin`;
    const binary = require('../../js/shared/prismBinary.js');
    const native = Buffer.from(await zip.file(binaryPath).async('uint8array'));
    const outer = binary.parseOuter(native);
    const vectors = [];
    const kept = [2, 0];
    for(const [type, size, header] of [[0x0015, 4, 4], [0x0016, 12, 2]]){
      const entry = outer.records.find(record => record.type === type);
      const count = Buffer.alloc(header);
      count.writeUInt16LE(kept.length);
      const payload = Buffer.concat([count, ...kept.map(index => native.subarray(
        entry.start + header + index * size, entry.start + header + (index + 1) * size))]);
      vectors.push({ entry, payload });
    }
    const plotted = outer.records.filter(record => record.type === 0x8028);
    native.writeUInt16LE(0xffff, plotted[1].start + 4);
    let nextStart = native.length;
    const replacements = new Map(vectors.map(({ entry, payload }) => {
      const replacement = { ...entry, start: nextStart, size: payload.length };
      nextStart += payload.length;
      return [entry, replacement];
    }));
    zip.file(binaryPath, binary.serializeOuter({ ...outer,
      bytes: Uint8Array.from(Buffer.concat([native, ...vectors.map(item => item.payload)])),
      records: outer.records.map(record => replacements.get(record) || record) }));
    const documentDataId = documentModel.sheets.data[0];
    const tableSheet = JSON.parse(await zip.file(`data/sheets/${documentDataId}/sheet.json`).async('string'));
    const csvPath = `data/tables/${tableSheet.table.uid}/data.csv`;
    const csvText = await zip.file(csvPath).async('string');
    const csvLines = csvText.trimEnd().split(/\r?\n/);
    const insertedSourceRow = 1;
    csvLines.splice(insertedSourceRow, 0, new Array(tableSheet.table.dataSets.length).fill('').join(','));
    zip.file(csvPath, `${csvLines.join('\n')}\n`);
    const contentPath = `data/tables/${tableSheet.table.uid}/content.json`;
    const content = JSON.parse(await zip.file(contentPath).async('string'));
    content.numberOfRows += 1;
    zip.file(contentPath, JSON.stringify(content));
    for(const datasetId of tableSheet.table.dataSets){
      const datasetPath = `data/sets/${datasetId}.json`;
      const dataset = JSON.parse(await zip.file(datasetPath).async('string'));
      for(const replicate of dataset.replicates || []){
        if(Number.isSafeInteger(replicate.firstRow) && replicate.firstRow >= insertedSourceRow){ replicate.firstRow += 1; }
        if(Number.isSafeInteger(replicate.lastRow) && replicate.lastRow >= insertedSourceRow){ replicate.lastRow += 1; }
      }
      zip.file(datasetPath, JSON.stringify(dataset));
    }
    const bytes = await zip.generateAsync({ type: 'nodebuffer' });
    const index = await importPrismBuffer(bytes, 'partial-graph-view.prism', {}, {
      inspectPrismOnly: true
    });

    const sourceTable = JSON.parse(await zip.file(`data/sheets/${index.prismTableId}/sheet.json`).async('string')).table;
    const full = await importPrismBuffer(source, 'full-graph-view.prism', {}, {  });
    const selectedIds = graph.inputDataSets;
    expect(index.prismImportViews).toEqual(expect.arrayContaining([
      expect.objectContaining({ graphId, viewDataSetIds: selectedIds, prismMeta: expect.objectContaining({ supported: true }) })
    ]));
    const errors = [];
    const selected = await importPrismBuffer(bytes, 'partial-graph-view.prism', {}, {
      prismTableId: index.prismTableId, prismGraphId: graphId,
      onError: error => errors.push(error?.message || String(error))
    });
    expect(errors).toEqual([]);
    expect(selected.prismSourceBinding).toMatchObject({
      datasetIds: sourceTable.dataSets, viewDatasetIds: selectedIds, graphDatasetIds: selectedIds
    });
    expect(selected.prismSourceBinding.sourceCellMap.dataRows.slice(0, 3)).toEqual([
      { sourceRow: 0, replicateIndex: null },
      { sourceRow: 2, replicateIndex: null },
      { sourceRow: 3, replicateIndex: null }
    ]);
    expect(selected.importedRows[0]).toHaveLength(2);
    expect(selected.importedRows[0]).toEqual([full.importedRows[0][2], full.importedRows[0][0]]);
    expect(selected.importedRows[1]).toEqual([full.importedRows[1][2], full.importedRows[1][0]]);
    expect(selected.importedRows[2]).toEqual([full.importedRows[2][2], full.importedRows[2][0]]);
    expect(selected.prismStyle.seriesStyles.map(style => style.dataSetId)).toEqual(selectedIds);
  });

  const pairedPnas = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'paired');

  test.each(['prism', 'pzfx'])('resolves every PNAS %s graph through structural references', async extension => {
    const bytes = fs.readFileSync(path.join(pairedPnas, `figure-PNAS.${extension}`));
    const first = await importPrismBuffer(bytes, `figure-PNAS.${extension}`, {}, {  });
    const expected = [
      ['EZH2/EZH1 ratio versus MKI67', 'EZH2/EZH1 ratio vs. proliferation', 'log2 EZH2/EZH1 ratio', 1677],
      ['EZH2 versus MKI67', 'EZH2 expression versus proliferation rate', 'log2 EZH2 expression', 1678],
      ['EZH1 versus MKI67', 'EZH1 expression versus proliferation rate', 'log2 EZH1 expression', 1678],
      ['EZH2/EZH1 ratio versus MKI67 bulk', 'EZH2/EZH1 ratio versus proliferation rate', 'EZH2/EZH1 ratio', 1678]
    ];
    expect(first.prismTables).toHaveLength(4);
    expect(first.prismImportViews).toHaveLength(4);
    expect(first.prismImportViews.map(view => view.tableId).sort())
      .toEqual(first.prismTables.map(table => table.id).sort());
    expect(first.prismImportViews.every(view => view.graphId && view.prismMeta?.supported !== false)).toBe(true);
    for(const [tableName, title, yLabel, yLength] of expected){
      const table = first.prismTables.find(item => item.title === tableName);
      const result = await importPrismBuffer(bytes, `figure-PNAS.${extension}`, {}, {
        prismTableId: table.id,
        prismGraphId: first.prismImportViews.find(view => view.tableId === table.id).graphId,
        suppressPrismBatch: true
      });
      expect(result.prismGraphAssociation.status).toBe('matched');
      expect(result.importedRows[0][1]).toBe('MKI67');
      if(extension === 'pzfx'){ expect(result.prismGraphAssociation.method).toBe('dataset-references'); }
      expect(result.prismStyle).toMatchObject({ title, yLabel, axisGeometry: {
        x: { storedUnits: 1677 }, y: { storedUnits: yLength }
      }, coverage: { titles: 'decoded', richText: 'runs-decoded' } });
      expect(result.prismStyle).toMatchObject({
        axisThickness: { encodedValue: 12, points: 1 },
        axisFrameGrid: { showFrame: false, gridAxes: { x: false, y: false } },
        axisScales: Object.fromEntries(['x', 'primaryY', 'secondaryY'].map(axis => [axis, { type: 'linear', code: 0 }])),
        axisNumberFormats: Object.fromEntries(['x', 'primaryY', 'secondaryY'].map(axis => [axis, { notation: 'decimal', code: 0 }]))
      });
      expect(result.prismStyle.titleTextObjects).toHaveLength(3);
      const fonts = window.Shared.tableImport.resolvePrismFontStyles(result.prismStyle);
      const titleSegments = fonts.graphTitle.inlineSegments;
      expect(titleSegments.filter(segment => segment.style.fontStyle === 'italic')
        .map(segment => title.slice(segment.start, segment.end).trim()).filter(Boolean))
        .toEqual(tableName.endsWith('bulk') ? ['versus'] : (tableName === 'EZH2/EZH1 ratio versus MKI67'
          ? ['vs.'] : tableName.startsWith('EZH1') ? ['EZH1', 'versus'] : ['EZH2', 'versus']));
      if(tableName.endsWith('bulk')){ expect(fonts.xTitle.fontStyle).toBe('italic'); }
      const isBulk = tableName.endsWith('bulk');
      expect(result.prismStyle.seriesStyles).toHaveLength(isBulk ? 1 : 4);
      if(!isBulk){
        expect(result.prismStyle.seriesStyles.map(item => item.shape)).toEqual(['circle', 'square', 'triangle-up', 'triangle-down']);
        expect(result.prismStyle.seriesStyles.map(item => item.symbolColor.hex)).toEqual(
          tableName.startsWith('EZH2/EZH1') ? ['#ff0000', '#0000ff', '#008000', '#ff8000']
            : ['#ff00ff', '#0000ff', '#00c000', '#ff8000']);
        if(extension === 'pzfx' && tableName === 'EZH2/EZH1 ratio versus MKI67'){
          const reader = require('../../js/shared/prismBinary.js');
          const transport = require('../../js/shared/pzfxTransport.js');
          const outer = reader.parseOuter(transport.open(bytes).readGraph(result.prismGraphId));
          expect(reader.extractSeriesLegendVisibility(outer)).toBeNull();
          expect(reader.extractSeriesLegendObjects(outer)).toBeNull();
          expect(Object.fromEntries(result.prismStyle.seriesStyles.map(item => [item.dataSetIndex, item.legendLabel])))
            .toEqual({
              0: 'Lymphoma\r> EZH2 LOF',
              1: 'Plexiform neurofibromas\r> EZH1 /2 redundancy',
              2: 'Autonomous adenomas\r> EZH1 GOF',
              3: 'Myelodysplastic syndromes\r> EZH2 LOF'
            });
        }
      }
      if(tableName === 'EZH2 versus MKI67'){
        expect(result.prismStyle.axisRanges).toMatchObject({ x: { min: -10, max: 10, manual: false }, primaryY: { min: -6, max: 6, manual: true } });
        expect(result.importedRows[1].slice(1, 3)).toEqual(['4.371014', '3.729798']);
      }
    }
  });

  async function pnasGraph(){
    const reader = require('../../js/shared/prismBinary.js');
    const zip = await global.JSZip.loadAsync(fs.readFileSync(path.join(pairedPnas, 'figure-PNAS.prism')));
    const binary = await zip.file('graphs/65715B38-83A7-480C-9DC1-8AA4DF21E61C/data.bin').async('uint8array');
    return { reader, binary };
  }

  function reverseSections(reader, binary, select){
    const outer = reader.parseOuter(binary);
    const sections = outer.records.filter(select).map(record => {
      const close = outer.records.find(item => item.offset > record.offset && item.depth === record.depth
        && item.type === ((record.type & 0x3FFF) | 0x4000));
      return { start: record.offset, end: close.offset + 2 };
    });
    const chunks = sections.map(span => binary.slice(span.start, span.end)).reverse();
    const parts = [];
    let position = 0;
    sections.forEach((span, index) => { parts.push(binary.slice(position, span.start), chunks[index]); position = span.end; });
    parts.push(binary.slice(position));
    return new Uint8Array(Buffer.concat(parts.map(part => Buffer.from(part))));
  }

  test('axis, title and plot identities survive renumbering and independent section ordering', async () => {
    const { reader, binary } = await pnasGraph();
    const baseline = await reader.inspect(binary, bytes => global.pako.inflate(bytes));
    const changed = binary.slice(), outer = reader.parseOuter(changed);
    const data = new DataView(changed.buffer);
    const segments = outer.records.filter(record => record.type === 0x8025);
    const ids = new Map(segments.map((record, index) => [data.getUint16(record.start, true), 60000 - index * 17]));
    const textParents = new Set(outer.records.filter(record => [0x002C, 0x102C].includes(record.type))
      .map(record => outer.nodes.get(record.offset)?.parent).filter(Boolean));
    const textIds = new Map(Array.from(textParents).map((record, index) => [data.getUint16(record.start, true), 40000 + index * 31]));
    for(const record of textParents){ data.setUint16(record.start, textIds.get(data.getUint16(record.start, true)), true); }
    for(const segment of segments){ data.setUint16(segment.start, ids.get(data.getUint16(segment.start, true)), true); }
    for(const record of outer.records){
      if(record.type === 0x0017 && record.size === 60){
        for(const offset of [54, 56, 58]){ data.setUint16(record.start + offset, ids.get(data.getUint16(record.start + offset, true)), true); }
        data.setUint16(record.start + 48, textIds.get(data.getUint16(record.start + 48, true)), true);
      }
      if(record.type === 0x0013 && record.size === 48){ data.setUint16(record.start + 32, textIds.get(data.getUint16(record.start + 32, true)), true); }
      if(record.type === 0x002A && record.size === 2 && ids.has(data.getUint16(record.start, true))){
        data.setUint16(record.start, ids.get(data.getUint16(record.start, true)), true);
      }
      if(record.type === 0x0015){
        for(let offset = 4; offset < record.size; offset += 4){ data.setUint32(record.start + offset, 50000 + 23 * data.getUint32(record.start + offset, true), true); }
      }
      if(record.type === 0x8028){ data.setUint16(record.start, 50000 + 23 * data.getUint16(record.start, true), true); }
      if(record.type === 0x002F && record.size === 2
        && outer.nodes.get(record.offset)?.parent?.type === 0x8020){
        data.setUint16(record.start, 50000 + 23 * data.getUint16(record.start, true), true);
      }
      if(record.type === 0x009C && record.size === 313){ data.setUint32(record.start + 4, 50000 + 23 * data.getUint32(record.start + 4, true), true); }
    }
    let reordered = reverseSections(reader, changed, record => record.type === 0x8025);
    const nextOuter = reader.parseOuter(reordered);
    const textContainers = new Set(nextOuter.records.filter(record => [0x802B, 0x902B].includes(record.type)
      && nextOuter.nodes.get(record.offset)?.parent?.type === 0x8020).map(record => nextOuter.nodes.get(record.offset).parent.offset));
    reordered = reverseSections(reader, reordered, record => textContainers.has(record.offset));
    const decoded = await reader.inspect(reordered, bytes => global.pako.inflate(bytes));
    expect(baseline.seriesLegendLabels).toHaveLength(4);
    for(const field of ['labels', 'axisGeometry', 'axisRanges', 'axisTextStyles', 'axisThickness', 'axisTickLengths', 'seriesStyles', 'seriesConnections', 'seriesLegendLabels']){
      const normalizeIds = value => ['seriesStyles', 'seriesConnections', 'seriesPlotTypes'].includes(field)
        ? value.map(({ plotObjectId, ...style }) => style) : value;
      const expected=field==='seriesLegendLabels'
        ? baseline[field].map(item=>({...item,plotObjectId:String(50000+23*Number(item.plotObjectId))}))
        : normalizeIds(baseline[field]);
      expect(normalizeIds(decoded[field])).toEqual(expected);
    }
  });

  test('decodes non-gray uniform literal text and line colors without dropping mixed colors', () => {
    const reader = require('../../js/shared/prismBinary.js');
    const rgba = (red, green, blue) => ({ type: 1, bytes: Uint8Array.of(red, green, blue, 255) });
    const tree = new Map([
      ['IPGAxSeg::textcolor', rgba(255, 0, 0)],
      ['PCFF_LineStyle::linecolor', rgba(0, 0, 255)]
    ]);
    expect(reader.colorsFromTree(tree)).toMatchObject({ fontColor: '#ff0000', axisColor: '#0000ff' });
    tree.set('other', new Map([['IPGAxSeg::textcolor', rgba(0, 255, 0)]]));
    expect(reader.colorsFromTree(tree)).toMatchObject({ fontColor: '', axisColor: '#0000ff' });
  });

  test('invalid references drop only the affected field group', async () => {
    const { reader, binary } = await pnasGraph();
    const changed = binary.slice(), outer = reader.parseOuter(changed);
    const summary = outer.records.find(record => record.type === 0x0017);
    new DataView(changed.buffer).setUint16(summary.start + 54, 65534, true);
    const decoded = await reader.inspect(changed, bytes => global.pako.inflate(bytes));
    expect(decoded.axisGeometry).toBeNull();
    expect(decoded.labels.yLabel).toBe('log2 EZH2 expression');
    expect(decoded.seriesStyles).toHaveLength(4);
    expect(decoded.coverage.axes).toBe('partial');
    const invalidPlots = binary.slice();
    const plotVector = reader.parseOuter(invalidPlots).records.find(record => record.type === 0x0015);
    const plotView = new DataView(invalidPlots.buffer);
    plotView.setUint32(plotVector.start + 4, plotView.getUint32(plotVector.start + 8, true), true);
    const rejected = await reader.inspect(invalidPlots, bytes => global.pako.inflate(bytes));
    expect(rejected.seriesStyles).toBeNull();
    expect(rejected.seriesConnections).toBeNull();
    expect(rejected.labels.title).toBe('EZH2 expression versus proliferation rate');
    expect(rejected.axisGeometry.x.storedUnits).toBe(1677);
  });

  test('an unsupported dataset style does not discard independently decoded sibling styles', async () => {
    const { reader, binary } = await pnasGraph();
    const outer = reader.parseOuter(binary);
    const baseline = reader.extractSeriesStyles(outer, null);
    const unsupported = outer.records.find(record => record.type === 0x009C && record.size === 313);
    unsupported.size = 306;
    const partial = reader.extractSeriesStyles(outer, null);
    expect(partial).toHaveLength(baseline.length - 1);
    expect(partial.every(style => baseline.some(original => JSON.stringify(original) === JSON.stringify(style)))).toBe(true);
    expect(reader.locateSeriesStyleFields(outer)).toBeNull();
  });

  test('PZFX source matching is independent of graph and table display names', async () => {
    const reader = require('../../js/shared/prismBinary.js');
    const doc = new DOMParser().parseFromString(fs.readFileSync(path.join(pairedPnas, 'figure-PNAS.pzfx'), 'utf8'), 'text/xml');
    const template = doc.querySelector('Template');
    const binary = global.pako.inflate(Buffer.from(template.textContent.replace(/\s/g, ''), 'base64'));
    const outer = reader.parseOuter(binary);
    for(const record of outer.records){
      const parent = outer.nodes.get(record.offset)?.parent;
      if(record.type === 0x0009 && [0x8008, 0x8012].includes(parent?.type)){
        binary.fill(88, record.start, record.start + record.size - 1);
      }
    }
    template.textContent = Buffer.from(global.pako.deflate(binary)).toString('base64');
    const table = doc.querySelector('Table[ID="Table1"]');
    table.querySelector('Title').textContent = 'Renamed independently';
    const result = await importPrismBuffer(Buffer.from(new XMLSerializer().serializeToString(doc)), 'renamed.pzfx', {}, {
      prismTableId: 'Table1', suppressPrismBatch: true
    });
    expect(result.prismGraphAssociation).toMatchObject({ status: 'matched', method: 'dataset-references' });
    expect(result.prismStyle.title).toBe('EZH2 expression versus proliferation rate');
    expect(result.prismStyle.seriesStyles.map(item => item.symbolColor.hex)).toEqual(['#ff00ff', '#0000ff', '#00c000', '#ff8000']);
    table.setAttribute('ID', 'Table999');
    const unrelated = await importPrismBuffer(Buffer.from(new XMLSerializer().serializeToString(doc)), 'unrelated.pzfx', {}, {
      prismTableId: 'Table999', suppressPrismBatch: true
    });
    expect(unrelated.prismGraphAssociation.status).toBe('unmatched');
    expect(unrelated.prismStyle).toBeUndefined();
  });

  test('scopes PZFX tables and graph templates to the embedded Prism project', async () => {
    const fixture = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'matched-pzfx', 'individual-baseline.pzfx'), 'utf8').replace(/^\s*<\?xml[^>]*\?>/i, '');
    const wrapped = Buffer.from(`<?xml version="1.0"?><stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
      <xsl:template match="/"><Template>stylesheet rule, not Prism graph bytes</Template><Table ID="XslDecoy"><Title>Decoy</Title></Table></xsl:template>
      ${fixture}
    </stylesheet>`);
    const result = await importPrismBuffer(wrapped, 'wrapped-project.pzfx', {}, {
      inspectPrismOnly: true, suppressPrismBatch: true
    });

    expect(result.prismTableCount).toBe(1);
    expect(result.prismTables.map(table => table.title)).toEqual(['Col: Entering replicate data']);
    expect(result.prismGraphAssociation.status).toBe('matched');
    expect(result.prismImportViews).toHaveLength(1);
    expect(result.prismImportViews[0].prismMeta.graphType).toBe('strip');
  });

  test('does not attach a graph with unresolved dataset references by title alone', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'matched-pzfx', 'individual-baseline.pzfx');
    const fixture = fs.readFileSync(fixturePath);
    const reader = require('../../js/shared/prismBinary.js');
    const rewritten = await rewritePzfxTemplate(fixture, binary => {
      const outer = reader.parseOuter(binary);
      const referenceVector = outer.records.find(record => record.type === 0x0016);
      expect(referenceVector).toBeTruthy();
      const graphSectionIndex = outer.records.findIndex(record => record.type === 0x8012 && record.depth === 1);
      expect(graphSectionIndex).toBeGreaterThanOrEqual(0);
      const sheetName = outer.records.slice(graphSectionIndex + 1)
        .find(record => record.type === 0x0009 && record.depth === 2);
      expect(sheetName).toBeTruthy();
      const sectionNameBytes = Buffer.alloc(sheetName.size, 0x20);
      Buffer.from('Unrelated Prism sheet', 'ascii').copy(sectionNameBytes);
      binary.set(sectionNameBytes, sheetName.start);
      const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
      const count = view.getUint16(referenceVector.start, true);
      for(let index = 0; index < count; index += 1){
        view.setUint32(referenceVector.start + 2 + index * 12, 0xFFFFFFFE, true);
      }
    });
    const result = await importPrismBuffer(rewritten, 'unresolved-source-reference.pzfx', {}, {
      inspectPrismOnly: true, suppressPrismBatch: true
    });

    expect(result.prismGraphAssociation.status).toBe('unmatched');
    expect(result.prismStyle).toBeNull();
    expect(result.prismImportViews).toHaveLength(2);
    expect(result.prismImportViews.find(view => !view.graphId)).toMatchObject({
      prismMeta: { supported: true, importLimitations: expect.arrayContaining([
        'This data-only view does not reproduce an original Prism graph.'
      ]) }
    });
    expect(result.prismImportViews.find(view => view.graphId)).toMatchObject({
      graphId: result.prismNativeGraphInventory[0].graphId,
      prismMeta: { supported: false, unsupportedReason: expect.stringMatching(/cannot be safely matched/) }
    });
  });

  test('legacy system colors stay unsupported without hiding decoded marker shapes', async () => {
    const reader = require('../../js/shared/prismBinary.js');
    const doc = new DOMParser().parseFromString(fs.readFileSync(path.join(pairedPnas, 'figure-PNAS.pzfx'), 'utf8'), 'text/xml');
    const binary = global.pako.inflate(Buffer.from(doc.querySelector('Template').textContent.replace(/\s/g, ''), 'base64'));
    const plot = reader.parseOuter(binary).records.find(record => record.type === 0x8028);
    binary[plot.start + 91] = 0x80;
    const graph = (await reader.inspectAll(binary, bytes => global.pako.inflate(bytes)))[0];
    const marker = graph.seriesStyles.find(item => item.dataSetIndex === 3);
    expect(marker.shape).toBe('triangle-down');
    expect(marker.symbolColor).toBeNull();
    expect(graph.coverage.fields.markerColors).toBe('partial');
    expect(graph.coverage.fields.markerShapes).toBe('decoded');
  });

  test.each([[22,'star'],[13,'asterisk'],[11,'cross'],[12,'plus'],[30,'circle-dot'],
    [36,'square-dot'],[31,'circle-cross']])('maps native marker code %s to %s', async (code,shape) => {
    const fixture = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'matched-pzfx', 'individual-baseline-boxplot.pzfx'));
    const pzfx = await rewritePzfxTemplate(fixture, (binary, outer, reader) => {
      const style = outer.records.find(record => record.type === 0x009C && record.size >= 110);
      binary[style.start + 34] = binary[style.start + 109] = code;
      return reader.serializeOuter(outer);
    });
    const doc = new DOMParser().parseFromString(Buffer.from(pzfx).toString('utf8'), 'text/xml');
    const graphBytes = global.pako.inflate(Buffer.from(doc.querySelector('Template').textContent, 'base64'));
    const reader = require('../../js/shared/prismBinary.js');
    const graph = (await reader.inspectAll(graphBytes, bytes => global.pako.inflate(bytes)))[0];
    expect(graph.seriesStyles[0]).toMatchObject({ shape, shapeCode: code, symbolOutlined: code >= 30 });
  });

  test.each([
    [0, 10, 'none', false, 2],
    [6, 14, 'overlay', true, 6],
    [0, 0, 'none', false, 0]
  ])('imports legacy Box visibility %i and body width %i from the style record', async (
    pointCode, widthCode, pointMode, pointsVisible, borderPoints
  ) => {
    const fixture = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'matched-pzfx', 'individual-baseline-boxplot.pzfx'));
    const pzfx = await rewritePzfxTemplate(fixture, (binary, outer, reader) => {
      for(const record of outer.records){
        if(record.type !== 0x009C || record.size <= 177) continue;
        record.size = 177;
        binary[record.start + 24] = binary[record.start + 105] = 0;
        binary[record.start + 125] = pointCode;
        // Deliberately leave the plot record's width copy untouched.
        binary[record.start + 149] = widthCode;
      }
      return reader.serializeOuter(outer);
    });
    const result = await importPrismBuffer(pzfx, 'box-legacy-style.pzfx', {}, { inspectPrismOnly: true });
    expect(result.prismMeta).toMatchObject({ graphType: 'box', pointMode });
    expect(result.prismStyle.whiskerRule).toBe('range');
    expect(result.prismStyle.seriesStyles).toHaveLength(3);
    for(const style of result.prismStyle.seriesStyles){
      expect(style).toMatchObject({ pointsVisible, borderThickness: { points: borderPoints } });
    }
  });

  test.each([
    ['prism/v1/test.prism', ['mean-sd', 'mean-sd']],
    ['prism-binary/v10/saveback/scatter-mixed-individual-native.prism', ['mean-sd', 'individual']],
    ['prism-binary/v10/saveback/scatter-mixed-mean-native.prism', ['mean-sd', 'mean']],
    ['prism-binary/v10/saveback/scatter-mixed-sem-native.prism', ['mean-sd', 'mean-sem']],
    ['prism-binary/v10/saveback/scatter-mixed-ci-native.prism', ['mean-sd', 'mean-ci']],
    ['prism-binary/v10/saveback/scatter-mixed-range-native.prism', ['mean-sd', 'mean-range']]
  ])('reads independent native XY presentations from %s', async (fixture, expected) => {
    const bytes = fs.readFileSync(path.join(__dirname, '..', 'fixtures', fixture));
    const result = await importPrismBuffer(bytes, path.basename(fixture), {}, {  });
    expect(result.prismMeta).toMatchObject({ component: 'scatter', tableFormat: 'grouped', prismXYPresentation: expected });
  });

  async function importPrismFixture(fixtureName, dataset = {}, options = {}) {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism', 'v1', fixtureName);
    return importPrismBuffer(fs.readFileSync(fixturePath), fixtureName, dataset, options);
  }

  async function inspectPrismFixture(fixtureName, prismTableId = '') {
    return importPrismFixture(fixtureName, {}, {
      inspectPrismOnly: true,
      prismTableId
    });
  }

  test('exposes exact source bytes and stable object IDs to the import binding handler', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism', 'v1', 'box-chart.prism');
    const sourceBytes = fs.readFileSync(fixturePath);
    const file = new window.File([sourceBytes], 'box-chart.prism', { type: 'application/octet-stream' });
    const input = document.createElement('input');
    input.type = 'file';
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    const onImportResult = jest.fn();
    window.Shared.tableImport.setPrismImportResultHandler(onImportResult);

    const result = await window.Shared.tableImport.openFile(input, {
      onRows: rows => ({ rows: rows.length, cols: rows[0]?.length || 0 })
    });

    expect(onImportResult).toHaveBeenCalledTimes(1);
    const [handledFile, handledResult, context] = onImportResult.mock.calls[0];
    expect(handledFile).toBe(file);
    expect(handledResult.prismSourceBinding).toMatchObject({
      sourceFormat: 'prism',
      dataSheetId: expect.any(String),
      tableId: expect.any(String),
      datasetIds: expect.any(Array)
    });
    expect(context.sourceBytes).toBeInstanceOf(ArrayBuffer);
    expect(Buffer.from(context.sourceBytes)).toEqual(sourceBytes);
    expect(result).not.toHaveProperty('prismSourceBytes');
  });

  test('audits routing and known unsupported formats for every Prism v1 fixture', async () => {
    const expectedByFile = {
      'box-chart.prism': { count: 1, component: 'box', supported: true },
      'column.pzfx': { count: 1, component: 'box', supported: true },
      'contingency.pzfx': { count: 1, component: '', supported: false },
      'demo_dataset.prism': { count: 14, component: 'box', supported: true },
      'demo_dataset.pzfx': { count: 14, component: 'box', supported: true },
      'example-file-line.prism': { count: 1, component: 'line', supported: true },
      'example-file-line-y-axis.prism': { count: 1, component: 'line', supported: true },
      'example-file-line-y-axis2.prism': { count: 1, component: 'line', supported: true },
      'example-file-prism10-axis-thickness-0.5.prism': { count: 1, component: 'box', supported: true },
      'example-file-prism10-test.prism': { count: 1, component: 'box', supported: true },
      'example-file-prism10.prism': { count: 1, component: 'box', supported: true },
      'example-file-scatter-axes-titles.prism': { count: 1, component: 'scatter', supported: true },
      'example-file-scatter.prism': { count: 1, component: 'scatter', supported: true },
      'individual-chart.prism': { count: 1, component: 'box', supported: true },
      'parts_of_whole.pzfx': { count: 1, component: 'pie', supported: true },
      'pie-chart.prism': { count: 1, component: 'pie', supported: true },
      'survival-graph.prism': { count: 1, component: 'survival', supported: true },
      'survival.pzfx': { count: 1, component: 'survival', supported: true },
      'test.prism': { count: 1, component: 'scatter', supported: true },
      'violin-chart.prism': { count: 1, component: 'box', supported: true },
      'violin-chart2.prism': { count: 1, component: 'box', supported: true },
      'x_y_no_rep.pzfx': { count: 1, component: 'scatter', supported: true }
    };
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism', 'v1');
    const files = fs.readdirSync(fixtureDir).filter(file => /\.(?:prism|pzfx)$/i.test(file)).sort();
    expect(files).toEqual(Object.keys(expectedByFile).sort());
    const results = {};
    for(const file of files){
      const result = await inspectPrismFixture(file);
      results[file] = result;
      expect(result?.prismTableCount).toBe(expectedByFile[file].count);
      expect(result?.prismMeta?.component || '').toBe(expectedByFile[file].component);
      expect(result?.prismMeta?.supported !== false).toBe(expectedByFile[file].supported);
      expect(result?.prismTables).toHaveLength(expectedByFile[file].count);
    }

    const unsupportedDemoTables = file => results[file].prismTables
      .filter(table => table.prismMeta?.supported === false)
      .map(table => table.title);
    const unsupportedSummaryTitles = [
      'XY: Entering mean with error values',
      'Y SEN', 'Y CVN', 'Y SD', 'Y SE', 'Y CV', 'Y error', 'Y high low'
    ];
    expect(unsupportedDemoTables('demo_dataset.prism')).toEqual(unsupportedSummaryTitles);
    expect(unsupportedDemoTables('demo_dataset.pzfx')).toEqual(unsupportedSummaryTitles);

    const componentFor = (file, title) => results[file].prismTables
      .find(table => table.title === title)?.prismMeta?.component || '';
    expect(componentFor('demo_dataset.prism', 'Data - missing columns')).toBe('line');
    expect(componentFor('demo_dataset.pzfx', 'Data - missing columns')).toBe('line');
  });

  async function buildGroupedBarOverlayFixture() {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism', 'v1', 'individual-chart.prism');
    const zip = await global.JSZip.loadAsync(fs.readFileSync(fixturePath));
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const dataSheetId = documentModel.sheets.data[0];
    const graphSheetId = documentModel.sheets.graphs[0];
    const sheetPath = `data/sheets/${dataSheetId}/sheet.json`;
    const graphPath = `graphs/${graphSheetId}/data.bin`;
    const sheet = JSON.parse(await zip.file(sheetPath).async('string'));
    sheet.table.format = 'grouped';
    zip.file(sheetPath, JSON.stringify(sheet));

    const prismBinary = require('../../js/shared/prismBinary.js');
    const graph = Buffer.from(await zip.file(graphPath).async('uint8array'));
    const wrapperRecord = prismBinary.parseOuter(graph)?.records.find(record =>
      record.type === 0x0013 && record.size === 48);
    if(!wrapperRecord){
      throw new Error('Could not locate the typed Prism column graph record');
    }
    graph.writeUInt16LE(13, wrapperRecord.start + 42);
    zip.file(graphPath, graph);
    return zip.generateAsync({ type: 'nodebuffer' });
  }

  function appendPzfxTemplate(pzfxBuffer, templateSourceBuffer){
    const sourceXml = Buffer.from(templateSourceBuffer).toString('utf8');
    const template = sourceXml.match(/<Template(?:\s[^>]*)?>[\s\S]*?<\/Template>/i)?.[0];
    if(!template){
      throw new Error('Could not find a PZFX graph template');
    }
    const xml = Buffer.from(pzfxBuffer).toString('utf8');
    const rootClose = /<\/GraphPadPrismFile\s*>/i;
    if(!rootClose.test(xml)){
      throw new Error('Could not find the PZFX project end tag');
    }
    return Buffer.from(xml.replace(rootClose, `${template}</GraphPadPrismFile>`));
  }

  function removePzfxTemplates(pzfxBuffer){
    const xml = Buffer.from(pzfxBuffer).toString('utf8');
    return Buffer.from(xml.replace(/<Template(?:\s[^>]*)?>[\s\S]*?<\/Template>/gi, ''));
  }

  async function rewritePzfxTemplate(pzfxBuffer, rewriteBinary, rewriteXml){
    const doc = new DOMParser().parseFromString(Buffer.from(pzfxBuffer).toString('utf8'), 'text/xml');
    const template = doc.querySelector('Template');
    if(!template) throw new Error('PZFX fixture has no graph template');
    const encoded = String(template.textContent || '').replace(/\s+/g, '');
    const binary = global.pako.inflate(Buffer.from(encoded, 'base64'));
    const reader = require('../../js/shared/prismBinary.js');
    const outer = reader.parseOuter(binary);
    if(!outer) throw new Error('Could not parse the PZFX graph template');
    const rewritten = await rewriteBinary?.(binary, outer, reader) ?? binary;
    const graphInfos = await reader.inspectAll(rewritten, bytes => global.pako.inflate(bytes));
    rewriteXml?.(doc, graphInfos);
    template.textContent = Buffer.from(global.pako.deflate(rewritten)).toString('base64');
    return Buffer.from(new XMLSerializer().serializeToString(doc));
  }

  async function buildPrismGraphRecordVariant(fixtureName){
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', fixtureName);
    const zip = await global.JSZip.loadAsync(fs.readFileSync(fixturePath));
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const graphPath = `graphs/${documentModel.sheets.graphs[0]}/data.bin`;
    const graph = Buffer.from(await zip.file(graphPath).async('uint8array'));
    const prismBinary = require('../../js/shared/prismBinary.js');
    const outer = prismBinary.parseOuter(graph);
    if(!outer){
      throw new Error('Could not parse the Prism graph binary');
    }
    let styleObjectId = 88;
    const records = [graph.subarray(0, 8)];
    outer.records.forEach(record => {
      if((record.type & 0xC000) === 0x4000){
        records.push(graph.subarray(record.offset, record.offset + 2));
        return;
      }
      let type = record.type;
      let payload = Buffer.from(graph.subarray(record.start, record.start + record.size));
      if(type === 0x002C){
        type = 0x102C;
      }else if(type === 0x002D){
        type = 0x102D;
      }else if(type === 0x8025 && payload.length >= 2){
        payload.writeUInt16LE(payload.readUInt16LE(0) + 27, 0);
      }else if(type === 0x0017 && payload.length === 60){
        // Renumber the referenced axis objects together with their owners.
        for(const offset of [54, 56, 58]){
          payload.writeUInt16LE(payload.readUInt16LE(offset) + 27, offset);
        }
      }else if(type === 0x002A && payload.length === 2){
        payload.writeUInt16LE(payload.readUInt16LE(0) + 27, 0);
      }
      if(type === 0x009C && payload.length === 313){
        const extension = Buffer.alloc(8);
        extension.writeUInt32LE(styleObjectId++, 0);
        payload = Buffer.concat([payload, extension]);
      }
      const header = Buffer.alloc(6);
      header.writeUInt16LE(type, 0);
      header.writeUInt32LE(payload.length, 2);
      records.push(header, payload);
    });
    zip.file(graphPath, Buffer.concat(records));
    return zip.generateAsync({ type: 'nodebuffer' });
  }

  async function buildSingletonConditionPrismFixture() {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism', 'v1', 'demo_dataset.prism');
    const zip = await global.JSZip.loadAsync(fs.readFileSync(fixturePath));
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    for (const dataSheetId of documentModel.sheets.data) {
      const sheetPath = `data/sheets/${dataSheetId}/sheet.json`;
      const sheet = JSON.parse(await zip.file(sheetPath).async('string'));
      if (String(sheet.table?.format || '').toLowerCase() !== 'grouped') continue;
      const tablePath = `data/tables/${sheet.table.uid}/data.csv`;
      const rows = (await zip.file(tablePath).async('string')).trim().split(/\r?\n/);
      zip.file(tablePath, `${rows[0]}\n`);
      break;
    }
    return zip.generateAsync({ type: 'nodebuffer' });
  }


  test('shares Prism axis and font conversions across graph importers', () => {
    const style = {
      axisColor: '#123456',
      axisThickness: { points: 3 },
      axisTickLengths: { x: { preset: 'normal', lengthPx: 8 }, y: { preset: 'short', lengthPx: 6 } },
      axisGeometry: {
        x: { cssPixelsAt96Dpi: 288 },
        y: { cssPixelsAt96Dpi: 192 }
      },
      axisTextStyles: {
        x: { fontSizePt: 14, bold: false, italic: true },
        y: { fontSizePt: 11, bold: true, italic: false }
      },
      axisScales: { x: { type: 'log', base: 2 } },
      axisPresentation: {
        x: { textColor: { hex: '#000080', opacity: 1 }, marks: [
          { value: 2, showLine: false, shadeToNext: true, shadeEnd: 4, shadeColor: '#b1e2d0', shadeOpacity: 50 }
        ] },
        primaryY: { textColor: { hex: '#000000', opacity: 1 } }
      },
      titleTextObjects: [{ fontSize: 16, bold: true }, { fontSize: 12, bold: false }, { fontSize: 13 }],
      fontFamily: 'Arial',
      fontColor: '#abcdef'
    };

    const axisStyle = window.Shared.tableImport.resolvePrismAxisStyle(style);
    expect(axisStyle).toMatchObject({
      color: '#123456',
      tickLengths: { x: 8, y: 6 },
      axisTargetPx: { x: 288, y: 192 },
      additionalTicks: {
        x: [{ value: 4, showLine: false, shadeToNext: true, shadeEnd: 16, shadeColor: '#b1e2d0', shadeOpacity: 50 }],
        y: []
      }
    });
    expect(axisStyle.strokeWidth).toBeCloseTo(3.832, 3);
    expect(window.Shared.tableImport.resolvePrismFontStyles(style)).toEqual({
      xTick: { fontSize: '14pt', fontWeight: '400', fontStyle: 'italic', fill: '#000080' },
      yTick: { fontSize: '11pt', fontWeight: '700', fontStyle: 'normal', fill: '#000000' },
      graphTitle: { fontSize: '16pt', fontWeight: '700' },
      xTitle: { fontSize: '12pt', fontWeight: '400' },
      yTitle: { fontSize: '13pt' },
      __graph__: { fontFamily: 'Arial', fill: '#abcdef' }
    });
  });

  test.each([[0, 'x'], [3, 'primaryY']])('decodes editable Prism reference positions and bands on %s (%s)', (segmentIndex, role) => {
    const { extractAxisPresentation } = require('../../js/shared/prismBinary.js');
    const bytes = new Uint8Array(4096);
    const data = new DataView(bytes.buffer);
    const records = [];
    const nodes = new Map();
    let start = 0;
    const add = (type, size, parent = null) => {
      const record = { type, size, start, offset: records.length, depth: parent ? parent.depth + 1 : 1 };
      start += size;
      records.push(record);
      nodes.set(record.offset, { children: [] });
      if(parent) nodes.get(parent.offset).children.push(record);
      return record.start;
    };
    add(0x8012, 0);
    const root = records[0];
    for(let axis = 0; axis < 3; axis += 1){
      const summary = add(0x0017, 60, root);
      [54, 56, 58].forEach((offset, index) => data.setUint16(summary + offset, axis * 3 + index, true));
    }
    for(let index = 0; index < 9; index += 1){
      const segment = add(0x8025, 134, root);
      data.setUint16(segment, index, true);
    }
    const segment = records[4 + segmentIndex];
    const positions = [43.2, 49.05, 54.89, 60.74, 66.59];
    const partners = [4, 3, 0xffffffff, 1, 0];
    const fills = [[144, 191, 249, 255], [255, 255, 224, 255], [0, 0, 0, 0]];
    positions.forEach((position, index) => {
      const mark = add(0x0026, 34, segment);
      data.setFloat64(mark, index === 0 && role === 'x' ? Number.MAX_VALUE : position, true);
      data.setUint16(mark + 8, index === 2 ? 3 : 1, true);
    });
    positions.forEach((position, index) => {
      const layout = add(0x00a2, 110, segment);
      data.setUint16(layout, 7, true);
      data.setFloat64(layout + 2, position - 0.001, true);
      for(const offset of [28, 70]) data.setUint32(layout + offset, index === 2 ? 0 : 8, true);
      for(const offset of [36, 74]) data.setUint32(layout + offset, partners[index], true);
      data.setFloat32(layout + 90, -3, true);
      data.setFloat32(layout + 94, 6, true);
    });
    const axes = [[], [], []];
    axes[segmentIndex / 3].push(new Map([['IPGAxSeg::addticks', partners.map((partner, index) => new Map([
      ['PCFF_ATick::fillcolor', { type: 1, bytes: fills[Math.min(index, partner)] }],
      ['PCFF_ATick::gridcolor', { type: 1, bytes: [0, 0, 0, 255] }]
    ]))]]));
    const graph = extractAxisPresentation({ bytes, records, nodes }, new Map([['IPGAxis_Array', axes]]));
    expect(graph[role].marks.map(mark => mark.value)).toEqual([
      role === 'x' ? positions[0] - 0.001 : positions[0], ...positions.slice(1)
    ]);
    expect(graph[role].marks.filter(mark => mark.showLine).map(mark => mark.linePattern)).toEqual(Array(4).fill('dashed'));
    expect(graph[role].marks.filter(mark => mark.shadeToNext)).toMatchObject([
      { shadeEnd: 66.59, shadeColor: '#90bff9', shadeOpacity: 100 },
      { shadeEnd: 60.74, shadeColor: '#ffffe0', shadeOpacity: 100 }
    ]);

    // Shade-only boundaries and an independent solid reference line use
    // different native records, but the same ordinary additional-tick model.
    const marks = records.filter(record => record.type === 0x0026);
    const layouts = records.filter(record => record.type === 0x00a2);
    for(const index of [0, 4]){
      data.setUint16(marks[index].start + 8, 0, true);
      for(const offset of [28, 70]) data.setUint32(layouts[index].start + offset, 0, true);
    }
    data.setUint16(marks[2].start + 8, 5, true);
    for(const offset of [28, 70]) data.setUint32(layouts[2].start + offset, 9, true);
    data.setFloat32(layouts[2].start + 94, 12, true);
    const decode = () => extractAxisPresentation({ bytes, records, nodes }, new Map([['IPGAxis_Array', axes]]))[role].marks;
    const recovered = decode();
    expect(recovered[0]).toMatchObject({ showLine: false, shadeToNext: true, shadeEnd: 66.59, shadeColor: '#90bff9' });
    expect(recovered.find(mark => mark.value === positions[2])).toMatchObject({
      showLine: true, linePattern: 'solid', lineThicknessCode: 9, lineColor: '#000000'
    });
    expect(recovered.some(mark => mark.value === positions[4])).toBe(false);
    // Mismatched mirrors cannot authorize a line or an inactive boundary.
    data.setUint32(layouts[2].start + 70, 8, true);
    data.setUint32(layouts[4].start + 74, 0xffffffff, true);
    expect(decode().some(mark => mark.value === positions[2])).toBe(false);
    expect(decode().some(mark => mark.shadeEnd === positions[4])).toBe(false);

    // Native weighted-pH reference: the legacy black grid color has byte
    // 16, yet the corroborated thick dashed stroke is visibly opaque.
    data.setUint16(marks[2].start + 8, 1, true);
    for(const offset of [28, 70]) data.setUint32(layouts[2].start + offset, 10, true);
    data.setFloat32(layouts[2].start + 94, 18, true);
    const colors = axes[segmentIndex / 3][0].get('IPGAxSeg::addticks');
    colors[2].set('PCFF_ATick::gridcolor', {type:1,bytes:[0,0,0,16]});
    colors[2].set('PCFF_ATick::patterncolor', {type:1,bytes:[0,0,0,255]});
    expect(decode().find(mark => mark.value === positions[2])).toMatchObject({
      showLine:true,linePattern:'dashed',lineThicknessCode:10,lineColor:'#000000',lineTransparency:0
    });
    data.setUint32(layouts[2].start + 70, 9, true);
    expect(decode().find(mark => mark.value === positions[2]).showLine).toBe(false);
  });

  test.each([249, 305, 317])('decodes typed colors and symbols from %i-byte series records, including dataset zero', styleRecordSize => {
    const reader = require('../../js/shared/prismBinary.js');
    const bytes = new Uint8Array(600);
    const data = new DataView(bytes.buffer);
    const graphSection = { type: 0x8012, depth: 1, offset: 0, start: 0, size: 0 };
    const plotIds = { type: 0x0015, depth: 2, offset: 1, start: 8, size: 8 };
    const plotInputs = { type: 0x0016, depth: 2, offset: 2, start: 16, size: 14 };
    const plot = { type: 0x8028, depth: 2, offset: 3, start: 40, size: 144 };
    const style = { type: 0x009C, depth: 3, offset: 4, start: 200, size: styleRecordSize };
    data.setUint32(plotIds.start, 1, true);
    data.setUint32(plotIds.start + 4, 7, true);
    data.setUint16(plotInputs.start, 1, true);
    data.setUint32(plotInputs.start + 2, 101, true);
    data.setUint16(plot.start, 7, true);
    bytes[style.start + 34] = 5;
    bytes[style.start + 109] = 5;
    bytes[style.start + 81] = 6;
    const outer = {
      bytes,
      records: [graphSection, plotIds, plotInputs, plot, style],
      nodes: new Map([
        [graphSection.offset, { children: [plotIds, plotInputs] }],
        [plotIds.offset, { children: [] }],
        [plotInputs.offset, { children: [] }],
        [plot.offset, { children: [style] }],
        [style.offset, { children: [] }]
      ])
    };
    const typedSymbolColor = { type: 1, bytes: Uint8Array.of(0, 0, 0, 255) };
    const rootTree = new Map([['SEDObject_Array', [new Map([['XYPlot_Map', new Map([
      ['PCFF_Plot::symbolcolor', typedSymbolColor]
    ])]])]]]);

    const [decoded] = reader.extractSeriesStyles(outer, rootTree);
    expect(decoded).toEqual(expect.objectContaining({
      dataSetIndex: 0,
      symbolColor: { rgba: [0, 0, 0, 255], hex: '#000000', opacity: 1 },
      shape: 'circle',
      symbolSize: 6
    }));
    expect(decoded.borderThickness).toEqual(styleRecordSize === 249 ? null : { encodedValue: 0, points: 0 });

    for(const [shapeCode, shape, outlined] of [[4, 'diamond', false], [9, 'diamond', true]]){
      bytes[style.start + 34] = shapeCode;
      bytes[style.start + 109] = shapeCode;
      const [decodedShape] = reader.extractSeriesStyles(outer, rootTree);
      expect(decodedShape).toEqual(expect.objectContaining({
        shape, symbolOutlined: outlined, symbolVisible: true
      }));
    }
    bytes[style.start + 34] = 0;
    bytes[style.start + 109] = 0;
    const [noMarker] = reader.extractSeriesStyles(outer, rootTree);
    expect(noMarker).toEqual(expect.objectContaining({ shape: '', symbolVisible: false }));

    data.setUint16(plot.start + 4, 102, true);
    if(styleRecordSize === 317){
      expect(reader.extractSeriesStyles(outer, rootTree)).toEqual([]);
      data.setUint32(style.start + 313, 102, true);
    }
    data.setUint16(plotInputs.start, 2, true);
    data.setUint32(plotInputs.start + 2, 101, true);
    data.setUint32(plotInputs.start + 14, 102, true);
    plotInputs.size = 26;
    const [mappedBySourceId] = reader.extractSeriesStyles(outer, rootTree, [
      { id: 'Table0', name: 'Source', dataSets: [101, 102] }
    ]);
    expect(mappedBySourceId.dataSetIndex).toBe(1);
  });

  test('maps only uniform identity-bound legend typography into ordinary legend font scope', () => {
    const resolve = window.Shared.tableImport.resolvePrismFontStyles;
    const entries = [
      { role: '', value: 'duplicate', legendPlotObjectId: '4', fontSize: 12, bold: true, italic: false },
      { role: '', value: 'duplicate', legendPlotObjectId: '8', fontSize: 12, bold: true, italic: false },
      { role: '', value: 'duplicate', fontSize: 30, bold: false, italic: true }
    ];
    expect(resolve({ textObjects: entries }).__legend__).toEqual({
      fontSize: '12pt', fontWeight: '700', fontStyle: 'normal'
    });
    const mixed = entries.map((item, index) => index === 1 ? { ...item, fontSize: 14 } : item);
    expect(resolve({ textObjects: mixed }).__legend__).toEqual({
      fontWeight: '700', fontStyle: 'normal'
    });
    expect(resolve({ textObjects: [entries[2]] }).__legend__).toBeUndefined();
    const rich = [{ ...entries[0], value: 'AB', displayRuns: [
      { start: 0, fontSize: 12, bold: true }, { start: 1, fontSize: 14, bold: false }
    ] }, entries[1]];
    expect(resolve({ textObjects: rich }).__legend__).toBeUndefined();
  });

  test('uses semantic axis-title records when Prism omits another title', () => {
    const fontStyles = window.Shared.tableImport.resolvePrismFontStyles({
      titleTextObjects: [{ fontSize: 14, bold: true }],
      textObjects: [
        { value: 'Graph', role: 'title', fontSize: 14, bold: true, italic: false },
        { value: 'XTitle', role: 'xLabel', fontSize: 12, bold: true, italic: false },
        { value: 'dataset A', role: '', fontSize: 11 }
      ]
    });

    expect(fontStyles).toEqual({
      graphTitle: { fontSize: '14pt', fontWeight: '700', fontStyle: 'normal' },
      xTitle: { fontSize: '12pt', fontWeight: '700', fontStyle: 'normal' }
    });
    expect(fontStyles).not.toHaveProperty('yTitle');
    expect(fontStyles).not.toHaveProperty('xTick');
  });

  test.each([
    [1, 'prism-01', 'active'], [19, 'prism-19', 'active'], [20, 'solid', 'inactive'],
    [3, 'prism-03', 'inactive', 'controlled/grouped-bar.prism', 2]
  ])(
    'imports native filled-body preset %i as %s (%s)', async (code, preset, activation,
      file = 'matched-pzfx/individual-baseline-boxplot.prism', plotId = 0) => {
      require('../../js/shared/prismBinary.js');
      require('../../js/shared/prismCapabilities.js');
      require('../../js/shared/prismCodec.js');
      const bytes = fs.readFileSync(path.join(__dirname,
        '../fixtures/prism-binary/v10', file));
      const zip = await window.JSZip.loadAsync(bytes);
      const project = JSON.parse(await zip.file('document.json').async('string'));
      const member = `graphs/${project.sheets.graphs[0]}/data.bin`;
      const raw = await zip.file(member).async('uint8array');
      zip.file(member, window.Shared.prismCodec.patchSeriesFillPattern(raw, plotId, code).after);
      const result = await importPrismBuffer(await zip.generateAsync({ type: 'uint8array' }),
        'native-pattern.prism', {}, { suppressPrismBatch: true });
      const style = result.prismStyle.seriesStyles.find(item => String(item.plotObjectId) === String(plotId));
      expect(style.filledBody).toMatchObject({ preset, activation, nativeCode: code,
        backgroundRGBA: style.fillColor.rgba, inkRGBA: style.patternColor.rgba,
        source: { plotObjectId: String(plotId), dataSetId: style.dataSetId } });
    }
  );

  test('projects active Prism runs through the remaining text with inherited typography', () => {
    const textObject = {
        value: 'Decoded font probe', role: 'title', objectId: 41, activeTextRunCount: 3,
        resolvedRuns: [
          { start: 0, family: 'Arial', status: 'resolved-storage-reference', fontSize: 12,
            bold: true, italic: false, script: 'normal', color: { rgba: [0, 0, 0, 255], hex: '#000000', opacity: 1 } },
          { start: 8, family: 'Corbel', status: 'resolved-storage-reference', fontSize: 18.5,
            bold: true, italic: false, script: 'superscript',
            color: { rgba: [230, 59, 60, 128], hex: '#e63b3c', opacity: 128 / 255 } },
          { start: 13, family: 'Corbel', status: 'resolved-storage-reference', fontSize: 14.15,
            bold: false, italic: false, script: 'subscript', color: { rgba: [0, 0, 0, 255], hex: '#000000', opacity: 1 } }
        ]
    };
    const fontStyles = window.Shared.tableImport.resolvePrismFontStyles({ textObjects: [textObject] });

    const style = fontStyles.graphTitle;
    expect(style).toMatchObject({ fontFamily: 'Arial', fontSize: '12pt' });
    expect(style.inlineSegments.map(segment => [segment.start, segment.end])).toEqual([
      [0, 8], [8, 13], [13, 'Decoded font probe'.length]
    ]);
    expect(style.inlineSegments.map(segment => segment.style.fontFamily)).toEqual([
      'Arial', 'Corbel', 'Corbel'
    ]);
    expect(style.inlineSegments.map(segment => segment.style.fontWeight)).toEqual([
      '700', '700', '400'
    ]);
    expect(style.inlineSegments[0].style.baselineShift).toBe('baseline');
    expect(style.inlineSegments[1].style.baselineShift).toBe('super');
    const rgbaFill = style.inlineSegments[1].style.fill.match(/^rgba\(230,\s*59,\s*60,\s*([\d.]+)\)$/);
    expect(rgbaFill).not.toBeNull();
    expect(Number(rgbaFill?.[1])).toBeCloseTo(textObject.resolvedRuns[1].color.opacity, 5);
    expect(style.inlineSegments[2].style.baselineShift).toBe('sub');

    for (const activeTextRunCount of [1, 2]) {
      const active = window.Shared.tableImport.resolvePrismFontStyles({
        textObjects: [{ ...textObject, activeTextRunCount,
          resolvedRuns: textObject.resolvedRuns.slice(0, activeTextRunCount) }]
      }).graphTitle;
      if(activeTextRunCount === 1){
        expect(active.inlineSegments).toBeUndefined();
        expect(active).toMatchObject({ fontFamily: 'Arial', fontSize: '12pt', fill: '#000000' });
      }else{
        expect(active.inlineSegments).toHaveLength(activeTextRunCount);
        expect(active.inlineSegments.at(-1)).toMatchObject({ start: 8, end: textObject.value.length });
      }
    }
  });

  test('keeps unresolved native font inheritance distinct from an explicit zero reference', () => {
    const reader = require('../../js/shared/prismBinary.js');
    const fonts = [{ id: 0, name: 'Corbel', usableFamilyName: true }];
    const [text] = reader.resolveTextFontReferences([{ objectId: 3, runs: [
      { start: 0, properties: { 1: 12 } },
      { start: 2, properties: { 2: 1 } },
      { start: 4, properties: { 0: 0 } },
      { start: 6, properties: { 2: 0 } }
    ] }], fonts);
    expect(text.runs.map(run => run.family)).toEqual([null, null, 'Corbel', 'Corbel']);
  });

  test('projects a single active scripted run with nominal parent size and smaller glyphs', () => {
    const { graphTitle } = window.Shared.tableImport.resolvePrismFontStyles({ textObjects: [{
      value: 'Script', role: 'title', resolvedRuns: [{ start: 0, fontSize: 12,
        script: 'superscript', bold: false, italic: false,
        color: { rgba: [230, 30, 60, 128], hex: '#e61e3c', opacity: 128 / 255 } }]
    }] });
    expect(graphTitle.fontSize).toBe('12pt');
    expect(graphTitle.inlineSegments).toEqual([{ start: 0, end: 6, style: {
      fontSize: '12px', fontWeight: '400', fontStyle: 'normal', baselineShift: 'super',
      fill: `rgba(230, 30, 60, ${128 / 255})`
    } }]);
  });

  test('converts measured exported Prism widths from points to CSS pixels', () => {
    const resolve = points => window.Shared.tableImport.resolvePrismAxisStyle({
      axisThickness: { points }
    }).strokeWidth;

    expect(resolve(1)).toBeCloseTo(1.9168, 4);
    expect(resolve(2)).toBeCloseTo(2.8744, 4);
    expect(resolve(3)).toBeCloseTo(3.832, 3);
  });

  test('maps parts-of-whole Prism files into pie grid rows', async () => {
    const result = await importPrismFixture('pie-chart.prism');

    expect(alertSpy).not.toHaveBeenCalled();
    expect(result.prismMeta).toMatchObject({
      kind: 'pie',
      dataFormat: 'y_single',
      tableClass: 'DataTable'
    });
    expect(result.importedRows).toEqual([
      ['Category', 'Number of Students', 'Expected'],
      ['A', '23', ''],
      ['B', '29', ''],
      ['C', '7', ''],
      ['D', '2', ''],
      ['E', '0', '']
    ]);
  });

  test.each(['prism', 'pzfx'])('preserves parts-of-whole graph types in %s files', async extension => {
    const directory = path.join(__dirname, '../fixtures/prism-binary/v10/parts-of-whole');
    for (const type of ['pie', 'donut', 'stacked']) {
      const name = `${type}.${extension}`;
      const result = await importPrismBuffer(fs.readFileSync(path.join(directory, name)), name, {}, {
        suppressPrismBatch: true
      });
      expect(result.prismMeta).toMatchObject({ component: 'pie', graphType: type });
      expect(result.prismStyle.graphType).toBe(type);
      expect(result.importedRows.slice(1, 6).map(row => row[0])).toEqual(['A', 'B', 'C', 'D', 'E']);
    }
  });

  test('replaces a selected PZFX template graph without changing other graph sections', async () => {
    const xml = fs.readFileSync(path.join(__dirname, '../fixtures/prism/v1/demo_dataset.pzfx'), 'utf8');
    const document = new DOMParser().parseFromString(xml, 'application/xml');
    const templates = Array.from(document.getElementsByTagName('Template'));
    const reader = require('../../js/shared/prismBinary.js');
    const template = templates.map(node => window.pako.inflate(Buffer.from(node.textContent.replace(/\s+/g, ''), 'base64')))
      .find(bytes => reader.extractTemplateGraphs(bytes).length > 1);
    expect(template).toBeTruthy();
    const graphs = reader.extractTemplateGraphs(template);
    const replacement = graphs[0].bytes.slice();
    const outer = reader.parseOuter(replacement);
    const record = outer.records.find(item => item.type === 0x0013 && item.size === 48);
    expect(record).toBeTruthy();
    replacement[record.start] ^= 1;
    const changed = reader.replaceTemplateGraph(template, 0, replacement);
    const restored = reader.extractTemplateGraphs(changed);
    expect(restored).toHaveLength(graphs.length);
    expect(restored[0].bytes).toEqual(replacement);
    for (let index = 1; index < graphs.length; index++) expect(restored[index].bytes).toEqual(graphs[index].bytes);
    expect(reader.replaceTemplateGraph(changed, 0, graphs[0].bytes)).toEqual(template);
  });

  test('edits PZFX XML values without changing unrelated source text', () => {
    const transport = require('../../js/shared/pzfxTransport.js');
    const original = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/parts-of-whole/donut.pzfx'), 'utf8');
    const editor = transport.createEditor(original);
    const table = editor.doc.getElementsByTagName('Table')[0];
    const value = table.getElementsByTagName('YColumn')[0].getElementsByTagName('d')[0];
    editor.replaceContent(value, '24 & < 25');
    expect(editor.render()).toBe(original.replace('<d>23</d>', '<d>24 &amp; &lt; 25</d>'));
    const empty = transport.createEditor('<GraphPadPrismFile><Table ID="x"><d Excluded="1"/></Table></GraphPadPrismFile>');
    empty.replaceContent(empty.doc.getElementsByTagName('d')[0], '2');
    expect(empty.render()).toContain('<d Excluded="1">2</d>');
    const formatted = '<!DOCTYPE GraphPadPrismFile [<!ELEMENT GraphPadPrismFile ANY>]><GraphPadPrismFile><!--keep--><d note="x > y"><![CDATA[é]]></d></GraphPadPrismFile>';
    const lexical = transport.createEditor(formatted);
    lexical.replaceContent(lexical.doc.getElementsByTagName('d')[0], 'λ & 2');
    expect(lexical.render()).toBe(formatted.replace('<![CDATA[é]]>', 'λ &amp; 2'));
    expect(() => lexical.replaceContent(lexical.doc.getElementsByTagName('d')[0], '\ud800')).toThrow();
    const annotated = transport.createEditor('<GraphPadPrismFile><Subcolumn><d>1</d><!--keep--><d>2</d></Subcolumn></GraphPadPrismFile>');
    expect(() => annotated.rewriteSubcolumn(annotated.doc.getElementsByTagName('Subcolumn')[0], [{ originalIndex: 1, value: '2' }])).toThrow();
  });

  test('extracts and rewrites UTF-16 PZFX while preserving opaque bytes', () => {
    const transport = require('../../js/shared/pzfxTransport.js');
    const source = '<GraphPadPrismFile><Table ID="x"><YColumn><Title>λ</Title><Subcolumn><d>1</d></Subcolumn></YColumn></Table></GraphPadPrismFile>  ';
    const body = new Uint8Array(2 + source.length * 2 + 3);
    body.set([0xff, 0xfe]);
    for(let index = 0; index < source.length; index += 1){
      body[2 + index * 2] = source.charCodeAt(index) & 0xff;
      body[3 + index * 2] = source.charCodeAt(index) >>> 8;
    }
    body.set([0x80, 0x81, 0x82], 2 + source.length * 2);
    const split = window.Shared.tableImport.extractPzfxXmlAndOpaquePayload(body);
    expect(split.encoding).toBe('utf-16le');
    expect(split.opaqueBytes).toEqual(new Uint8Array([0x80, 0x81, 0x82]));
    const editor = transport.open(body);
    const cell = editor.doc.getElementsByTagName('d')[0];
    editor.replaceContent(cell, '2');
    const output = editor.render();
    expect(output.slice(-3)).toEqual(new Uint8Array([0x80, 0x81, 0x82]));
    const decoded = new TextDecoder('utf-16le').decode(output.slice(0, -3));
    expect(decoded).toContain('<d>2</d>');
    expect(decoded).toContain('λ');
  });

  test('round trips a PZFX graph template and preserves opaque trailing bytes', async () => {
    const transport = require('../../js/shared/pzfxTransport.js');
    const reader = require('../../js/shared/prismBinary.js');
    const input = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/parts-of-whole/donut.pzfx'));
    const source = Uint8Array.from([...input, 255, 0, 42]);
    const project = transport.open(source);
    expect(project.render()).toEqual(source);
    const graph = project.readGraph('pzfx-template:0:graph:0');
    const record = reader.parseOuter(graph).records.find(item => item.type === 0x80d6);
    new DataView(graph.buffer, graph.byteOffset).setUint32(record.start + 20, 1, true);
    project.writeGraph('pzfx-template:0:graph:0', graph);
    const candidate = project.render();
    expect(Array.from(candidate.slice(-3))).toEqual([255, 0, 42]);
    const reopened = transport.open(candidate);
    const info = await reader.inspect(reopened.readGraph('pzfx-template:0:graph:0'), bytes => window.pako.inflate(bytes));
    expect(info.partsOfWholeGraphType).toBe('pie');
    const sourceXml = window.Shared.tableImport.extractPzfxXmlAndOpaquePayload(source).xmlText;
    const candidateXml = window.Shared.tableImport.extractPzfxXmlAndOpaquePayload(candidate).xmlText;
    const omitTemplate = text => text.replace(/(<Template\b[^>]*>)[\s\S]*?(<\/Template>)/g, '$1$2');
    expect(omitTemplate(candidateXml)).toBe(omitTemplate(sourceXml));
    expect(project.render()).toEqual(candidate);
  });

  test('writes mapped PZFX source cells while preserving unrelated XML', async () => {
    const transport = require('../../js/shared/pzfxTransport.js');
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/parts-of-whole/donut.pzfx'));
    const imported = await importPrismBuffer(bytes, 'donut.pzfx', {}, { suppressPrismBatch: true });
    const project = transport.open(bytes);
    const source = imported.prismSourceTable;
    const matrix = source.data.map(row => row.slice());
    matrix[1][1] = '24';
    const binding = { ...imported.prismSourceBinding, sourceProjection: source.projection, sourceHeader: source.data[0] };
    const data = imported.importedRows.map(row => row.slice());
    data[1][1] = '24';
    project.writeTable(binding, { linkedSourceData: matrix, payload: { data } });
    const expected = bytes.toString('utf8').replace('<d>23</d>', '<d>24</d>');
    expect(new TextDecoder().decode(project.render())).toBe(expected);
  });

  test('keeps native numeric spellings in untouched PZFX cells', async () => {
    const transport = require('../../js/shared/pzfxTransport.js');
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/linked/testline.pzfx'));
    const imported = await importPrismBuffer(bytes, 'testline.pzfx', {}, { suppressPrismBatch: true });
    const source = imported.prismSourceTable;
    const project = transport.open(bytes);
    const matrix = source.data.map(row => row.slice());
    matrix[1][0] = '9';
    const data = imported.importedRows.map(row => row.slice());
    const mapping = source.projection.cells[1].indexOf(source.projection.width);
    if(mapping >= 0) data[1][mapping] = '9';
    project.writeTable({ ...imported.prismSourceBinding, sourceProjection: source.projection, sourceHeader: source.data[0] },
      { linkedSourceData: matrix, payload: { data } });
    expect(new TextDecoder().decode(project.render())).toBe(bytes.toString('utf8').replace('<d>3.4</d>', '<d>9</d>'));
  });

  test('writes ordinary X edits through mirrored PZFX advanced-X columns', async () => {
    const transport = require('../../js/shared/pzfxTransport.js');
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/paired/line-graph.pzfx'));
    const imported = await importPrismBuffer(bytes, 'line-graph.pzfx', {}, { suppressPrismBatch: true });
    const project = transport.open(bytes);
    const source = imported.prismSourceTable;
    const matrix = source.data.map(row => row.slice());
    matrix[1][0] = '10';
    const data = imported.importedRows.map(row => row.slice());
    data[1][0] = '10';
    project.writeTable({ ...imported.prismSourceBinding, sourceProjection: source.projection, sourceHeader: source.data[0] },
      { linkedSourceData: matrix, payload: { data } });
    const xml = new TextDecoder().decode(project.render());
    expect(xml).toMatch(/<XColumn[\s\S]*?<d>10<\/d>/);
    expect(xml).toMatch(/<XAdvancedColumn[\s\S]*?<d>10<\/d>/);
  });

  test('decodes individual slice fills for Prism parts-of-whole charts', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const read = async file => importPrismBuffer(
      fs.readFileSync(path.join(controlled, file)), file
    );
    const baseline = await read('pie-chart-import-baseline.prism');
    const redSlice = await read('pie-chart-import-slice-B-red.prism');

    expect(baseline.prismMeta.component).toBe('pie');
    expect(baseline.prismStyle.pieSlices.map(slice => slice.fillColor.hex))
      .toEqual(['#000000', '#a0a0a4', '#808080', '#d4d4d4', '#000000']);
    expect(redSlice.prismStyle.pieSlices.map(slice => slice.fillColor.hex))
      .toEqual(['#000000', '#ff0000', '#808080', '#d4d4d4', '#000000']);
    expect(redSlice.prismStyle.pieSlices[4].fillColor.opacity).toBe(0);
  });

  test('decodes enabled state and calibrated outer border width for Prism Pie charts', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const read = async file => importPrismBuffer(
      fs.readFileSync(path.join(controlled, file)), file
    );
    const onePoint = await read('pie-outer-border-1pt.prism');
    const threePoint = await read('pie-outer-border-3pt.prism');
    const sixPoint = await read('pie-outer-border-6pt.prism');
    const disabled = await read('pie-outer-border-off.prism');
    const width = points => 0.9576 * points + 0.9592;

    for (const result of [onePoint, threePoint, sixPoint, disabled]) {
      expect(result.prismMeta.graphType).toBe('pie');
    }

    expect(onePoint.prismStyle.pieBorder.outer).toMatchObject({
      enabled: true,
      thickness: { encodedValue: 9, points: 1 }
    });
    expect(threePoint.prismStyle.pieBorder.outer).toMatchObject({
      enabled: true,
      thickness: { encodedValue: 11, points: 3 }
    });
    expect(threePoint.prismStyle.pieBorder.inner).toMatchObject({
      enabled: false,
      color: { hex: '#000000' },
      thickness: { encodedValue: 10, points: 2, automatic: true, cssPixels: width(2) }
    });
    expect(sixPoint.prismStyle.pieBorder.outer).toMatchObject({
      enabled: true,
      thickness: { encodedValue: 14, points: 6 }
    });
    expect(threePoint.prismStyle.pieBorder.outer.thickness.cssPixels).toBeCloseTo(width(3), 5);
    expect(disabled.prismStyle.pieBorder.outer).toMatchObject({
      enabled: false,
      thickness: { points: 3 }
    });
  });

  test.each(['pie', 'donut'])('writes manual perimeter width in the original %s PZFX template', async kind => {
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    require('../../js/shared/pzfxTransport.js');
    const name = `${kind}.pzfx`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/parts-of-whole', name));
    const imported = await importPrismBuffer(bytes, name);
    const shared = window.Shared;
    const sourceBinding = imported.prismSourceBinding;
    const source = shared.pzfxTransport.open(bytes);
    const graph = source.readGraph(sourceBinding.graphId);
    const original = shared.prismBinary.locatePieBorderFields(shared.prismBinary.parseOuter(graph));
    expect(original.outer.automatic).toBe(true);
    const metadata = { title: imported.prismStyle.title, type: 'pie', uiState: null };
    const baseline = { type: 'pie', data: imported.importedRows, config: {
      chartType: kind, outerBorderEnabled: original.outer.enabled,
      outerBorderWidth: prismThicknessToCssPixels(original.outer.points)
    } };
    const proof = await shared.prismDocument.createSavebackProof(baseline, {}, metadata);
    proof.prismGraphBinaryHash = await shared.prismDocument.sha256(graph);
    const payload = { ...baseline, config: { ...baseline.config, outerBorderWidth: prismThicknessToCssPixels(6) } };
    const result = await shared.prismWriter.preflight({
      sourceBytes: bytes,
      descriptor: { sourceFormat: 'pzfx', baselineHash: await shared.prismDocument.sha256(bytes) },
      bindings: [{ tab: { id: 'radial-perimeter', ...metadata, payload, layout: {} },
        binding: { ...sourceBinding, component: 'pie', savebackProof: proof } }]
    });
    expect(result.available).toBe(true);
    const saved = await importPrismBuffer(result.candidateBytes, name);
    expect(saved.importedRows).toEqual(imported.importedRows);
    expect(saved.prismStyle.pieBorder.inner).toEqual(imported.prismStyle.pieBorder.inner);
    expect(saved.prismStyle.pieBorder.outer.thickness).toMatchObject({ points: 6, automatic: false });
  });

  test('maps survival Prism files into survival grid rows', async () => {
    const result = await importPrismFixture('survival-graph.prism');

    expect(result.prismMeta).toMatchObject({
      kind: 'survival',
      dataFormat: 'y_single',
      tableClass: 'XYDataTable',
      groupLabels: ['Control', 'Treated'],
      xTitle: 'Days elapsed'
    });
    expect(result.importedRows).toEqual([
      ['Control', '46', '1', '', '', '', ''],
      ['Control', '46', '0', '', '', '', ''],
      ['Control', '64', '0', '', '', '', ''],
      ['Control', '78', '1', '', '', '', ''],
      ['Control', '124', '1', '', '', '', ''],
      ['Control', '130', '0', '', '', '', ''],
      ['Control', '150', '0', '', '', '', ''],
      ['Control', '150', '0', '', '', '', ''],
      ['Treated', '9', '1', '', '', '', ''],
      ['Treated', '26', '1', '', '', '', ''],
      ['Treated', '43', '0', '', '', '', ''],
      ['Treated', '46', '1', '', '', '', ''],
      ['Treated', '64', '1', '', '', '', ''],
      ['Treated', '75', '1', '', '', '', ''],
      ['Treated', '100', '1', '', '', '', ''],
      ['Treated', '130', '0', '', '', '', ''],
      ['Treated', '150', '0', '', '', '', '']
    ]);
    expect(result.prismStyle.seriesStyles.map(style => style.dataSetTitle))
      .toEqual(['Control', 'Treated']);
    expect(result.prismStyle.seriesStyles.map(style => style.lineColor.hex))
      .toEqual(['#000000', '#000000']);
    expect(result.prismMeta.prismDatasetPresentation).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'survival-curve', family: 'survival' })
    ]));
    expect(result.prismMeta.prismDatasetPresentation.every(record => (
      record.xyPresentation === null
      && record.connectLines === null
      && record.pointsVisible === null
    ))).toBe(true);
  });

  test('maps Prism Survival line styles and percentage ticks to their group labels', async () => {
    const file = 'survival-three-groups-tick-normal.prism';
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', file);
    const result = await importPrismBuffer(fs.readFileSync(fixturePath), file);

    expect(result.prismMeta).toMatchObject({
      component: 'survival',
      groupLabels: ['Control', 'Treatment A', 'Treatment B']
    });
    expect(result.prismStyle.seriesStyles.map(style => style.dataSetTitle))
      .toEqual(['Control', 'Treatment A', 'Treatment B']);
    expect(result.prismStyle.seriesStyles.map(style => style.lineColor.hex))
      .toEqual(['#000000', '#000000', '#000000']);
    expect(result.prismStyle.seriesStyles.map(style => style.symbolColor.hex))
      .toEqual(['#000000', '#000000', '#000000']);
    expect(result.prismStyle.axisRanges.primaryY).toMatchObject({
      manual: false,
      min: 0,
      max: 110,
      majorTickInterval: 50
    });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(result.prismStyle).tickIntervals)
      .toEqual({ x: 100, y: 50 });
  });

  test('associates the sole graph with a one-table Prism Survival project', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const baseline = await importPrismBuffer(
      fs.readFileSync(path.join(controlled, 'survival-baseline-20261026.prism')),
      'survival-baseline-20261026.prism'
    );
    const normalYTicks = await importPrismBuffer(
      fs.readFileSync(path.join(controlled, 'survival-yaxis-tick-normal-20261026.prism')),
      'survival-yaxis-tick-normal-20261026.prism'
    );
    const onePointLine = await importPrismBuffer(
      fs.readFileSync(path.join(controlled, 'survival-line-1pt-20261026.prism')),
      'survival-line-1pt-20261026.prism'
    );

    expect(baseline.prismMeta.component).toBe('survival');
    expect(baseline.prismStyle).toMatchObject({
      title: 'Survival proportions: Survival of Three groups',
      xLabel: 'Days',
      yLabel: 'Probability of Survival',
      graphTitleVisible: true,
      axisGeometry: { x: { cssPixelsAt96Dpi: 288 }, y: { cssPixelsAt96Dpi: 192 } },
      axisThickness: { points: 2 },
      axisTextStyles: {
        x: { fontSizePt: 11, bold: true },
        y: { fontSizePt: 11, bold: true }
      }
    });
    expect(baseline.prismStyle.titleTextObjects.map(item => ({ fontSize: item.fontSize, bold: item.bold })))
      .toEqual([{ fontSize: 14, bold: true }, { fontSize: 12, bold: true }, { fontSize: 12, bold: true }]);
    expect(baseline.prismStyle.seriesStyles.map(item => item.dataSetTitle))
      .toEqual(['Control', 'Treatment A', 'Treatment B']);
    expect(baseline.prismStyle.seriesStyles.map(item => item.lineThickness.points)).toEqual([2, 2, 2]);
    expect(onePointLine.prismStyle.seriesStyles.map(item => item.lineThickness.points)).toEqual([2, 1, 2]);
    expect(onePointLine.prismStyle.seriesStyles.map(item => item.lineColor.hex))
      .toEqual(['#000000', '#000000', '#000000']);
    expect(onePointLine.prismMeta.prismDatasetPresentation).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'survival-curve', family: 'survival' })
    ]));
    expect(onePointLine.prismMeta.prismDatasetPresentation.every(record => record.family === 'survival'))
      .toBe(true);
    expect(normalYTicks.prismStyle.seriesStyles.map(item => [item.dataSetTitle, item.lineColor.hex]))
      .toEqual([
        ['Control', '#000000'],
        ['Treatment A', '#000000'],
        ['Treatment B', '#000000']
      ]);
    expect(normalYTicks.prismStyle.axisTickLengths.y).toEqual({ code: 3, storedValue: 3, preset: 'normal', lengthPx: 8 });
  });

  test('captures explicit Prism box graph subtype for column data', async () => {
    const result = await importPrismFixture('box-chart.prism');

    expect(result.prismMeta).toMatchObject({
      kind: 'column',
      dataFormat: 'y_single',
      tableClass: 'DataTable',
      graphType: 'box'
    });
  });

  test('exposes Column Box point visibility through the shared dataset contract', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled',
      'individual-baseline-boxplot.prism');
    const result = await importPrismBuffer(fs.readFileSync(fixturePath), 'individual-baseline-boxplot.prism');
    expect(result.prismMeta.prismDatasetPresentation).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'dataset-series', family: 'column' })
    ]));
    expect(result.prismMeta.prismDatasetPresentation.map(record => record.pointsVisible))
      .toEqual([false, false, false]);
  });

  test('preserves XY replicate line graphs instead of inferring individual values', async () => {
    const result = await importPrismFixture('example-file-line-y-axis.prism');

    expect(result.prismMeta).toMatchObject({
      kind: 'line',
      component: 'line',
      adapter: 'xy-series',
      tableType: 'xy',
      tableFormat: 'grouped',
      replicatesCount: 3
    });
    expect(result.importedRows[0]).toEqual([
      'Hours', 'Control', '', '',
      'Treated', '', ''
    ]);
    expect(result.importedRows[1]).toEqual(['0', '45', '34', '', '34', '31', '29']);
    expect(result.prismStyle.graphType).toBeUndefined();
  });

  test.each([
    ['scatter-graph.prism', 'scatter', false],
    ['line-graph.prism', 'line', true]
  ])('routes XY %s by its connecting-line setting', async (file, graphType, connectLines) => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', file);
    const result = await importPrismBuffer(fs.readFileSync(fixturePath), file);

    expect(result.prismMeta).toMatchObject({
      kind: graphType,
      component: graphType,
      graphType,
      graphTypeSource: 'series-connections',
      tableType: 'xy',
      dataFormat: 'y_single'
    });
    expect(result.prismTables.find(table => table.id === result.prismTableId)?.prismMeta).toMatchObject({
      component: graphType,
      graphType,
      graphTypeSource: 'series-connections'
    });
    expect(result.prismGraphBinary.seriesConnections).toHaveLength(3);
    expect(result.prismGraphBinary.seriesConnections.every(series => series.connectLines === connectLines)).toBe(true);
    expect(result.prismMeta.prismDatasetPresentation).toHaveLength(3);
    expect(result.prismMeta.prismDatasetPresentation.every(series => series.connectLines === connectLines)).toBe(true);
    expect(result.importedRows[1]).toEqual(graphType === 'line'
      ? ['0', '256.652', '253.412', '235.171']
      : ['', '0', '256.652', '253.412', '235.171']);
  });

  test.each([
    'xy-individual-values-baseline.prism',
    'xy-boxplot-baseline.prism',
    'treated-size-6.prism'
  ])('routes categorical XY graphs independently of replicate storage: %s', async file => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', file);
    const result = await importPrismBuffer(fs.readFileSync(fixturePath), file);

    expect(result.prismMeta).toMatchObject({
      kind: 'column',
      component: 'box',
      adapter: 'box-xy-categorical',
      tableType: 'xy',
      tableFormat: 'single',
      replicatesCount: 3,
      graphType: file === 'xy-boxplot-baseline.prism' ? 'box' : 'strip',
      graphTypeSource: 'pcff-record'
    });
    expect(result.importedRows).toHaveLength(7);
    expect(result.importedRows.every(row => row.length === 7)).toBe(true);
    expect(result.importedRows[1]).toEqual(['0', '45', '34', '', '34', '31', '29']);
    const projection = result.prismMeta.prismGraphPresentation;
    expect(projection.seriesColumns).toEqual([[1, 2, 3], [4, 5, 6]]);
    const analysis = window.Shared.tableImport.projectPrismCategoricalAnalysis({ data: result.importedRows }, projection);
    expect(analysis.data[0]).toEqual(['Control', 'Treated']);
    expect(analysis.data[1][0]).toBe(39.5);
    expect(analysis.data[1][1]).toBeCloseTo(94 / 3, 12);
    expect(analysis.colCount).toBe(2);
    expect(result.prismStyle.graphType).toBe(result.prismMeta.graphType);
  });

  test('genuine numeric XY replicates remain Scatter and retain all replicates', async () => {
    const result = await importPrismFixture('test.prism');
    expect(result.prismMeta).toMatchObject({ component: 'scatter', tableType: 'xy',
      tableFormat: 'grouped', replicatesCount: 3, graphTypeSource: 'series-connections' });
    expect(result.prismMeta.prismGraphPresentation).toBeUndefined();
    expect(result.importedRows[1]).toEqual(['', '0', '45', '34', '', '12', '', '20']);
  });

  test('categorical analysis honors exclusions without changing editable raw observations', async () => {
    const result = await importPrismFixture('test.prism');
    const raw = result.importedRows.map(row => row.slice(1));
    const before = JSON.stringify(raw);
    const analysis = window.Shared.tableImport.projectPrismCategoricalAnalysis({ data: raw,
      excluded: { cells: [{ row: 1, col: 2 }], cols: [4], rows: [2] } }, {
      version: 1, kind: 'xy-row-means', xColumn: 0, seriesColumns: [[1, 2, 3], [4, 5, 6]]
    });
    expect(analysis.data[1]).toEqual([45, 20]);
    expect(analysis.data[2]).toEqual([null, null]);
    expect(JSON.stringify(raw)).toBe(before);
    // HOT exports exclusions as [physicalRow, physicalColumn] pairs, whereas
    // imported metadata may use {row, col}. Both must mean the same cells.
    const restored = window.Shared.tableImport.projectPrismCategoricalAnalysis({ data: raw,
      excluded: { cells: [[1, 2]], cols: [4], rows: [2] } }, {
      version: 1, kind: 'xy-row-means', xColumn: 0, seriesColumns: [[1, 2, 3], [4, 5, 6]]
    });
    expect(restored.data).toEqual(analysis.data);
  });

  test('decodes a per-condition red square marker in a Prism individual-values graph', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', 'individual-red-square.prism');
    const result = await importPrismBuffer(fs.readFileSync(fixturePath), 'individual-red-square.prism');

    expect(result.prismStyle.seriesStyles.map(style => style.shape)).toEqual(['circle', 'circle', 'square']);
    expect(result.prismStyle.seriesStyles.map(style => style.dataSetTitle)).toEqual(['Untreated', 'Placebo', 'Treated']);
    expect(result.prismStyle.seriesStyles.map(style => style.symbolColor.hex)).toEqual(['#000000', '#000000', '#ff0000']);
    expect(result.prismStyle.seriesStyles.map(style => style.symbolBorderColor.hex)).toEqual(['#000000', '#000000', '#000000']);
    expect(result.prismStyle.axisGeometry.x.approximateCm).toBeCloseTo(3.39, 2);
    expect(result.prismStyle.axisGeometry.y.approximateCm).toBeCloseTo(5.08, 2);
    expect(result.prismStyle.axisGeometry.x.cssPixelsAt96Dpi).toBe(128);
    expect(result.prismStyle.axisGeometry.y.cssPixelsAt96Dpi).toBe(192);
    expect(result.prismStyle.axisThickness.points).toBe(1);
  });

  test('decodes per-dataset bar and box fill, border color, and border thickness', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const read = async file => importPrismBuffer(fs.readFileSync(path.join(controlled, file)), file);
    const baseline = await read('individual-baseline-boxplot.prism');
    const noBorder = await read('individual-baseline-bar-no-border.prism');
    const onePixel = await read('individual-baseline-boxplot-1px-border.prism');
    const redFill = await read('individual-baseline-boxplot-Treated-red-filled.prism');
    const redBorder = await read('individual-baseline-boxplot-treated-border-red.prism');

    expect(baseline.prismStyle.seriesStyles.map(style => style.fillColor.hex))
      .toEqual(['#000000', '#a0a0a4', '#808080']);
    expect(baseline.prismStyle.seriesStyles.map(style => style.borderColor.hex))
      .toEqual(['#000000', '#000000', '#000000']);
    expect(baseline.prismStyle.seriesStyles.map(style => style.borderThickness.encodedValue))
      .toEqual([18, 18, 18]);
    expect(baseline.prismStyle.seriesStyles.map(style => style.borderThickness.points))
      .toEqual([2, 2, 2]);
    expect(baseline.prismStyle.seriesStyles.map(style => style.symbolBorderColor.hex))
      .toEqual(['#000000', '#000000', '#000000']);
    baseline.prismStyle.seriesStyles.forEach(style => {
      expect(style.borderThickness.cssPixels).toBeCloseTo(prismThicknessToCssPixels(2), 4);
    });
    expect(baseline.prismStyle.seriesStyles[0].fillColor.opacity).toBeCloseTo(0.502, 3);

    expect(noBorder.prismStyle.seriesStyles.map(style => style.borderThickness))
      .toEqual(Array(3).fill({ encodedValue: 0, points: 0, cssPixels: 0 }));
    expect(onePixel.prismStyle.seriesStyles.map(style => style.borderThickness.points))
      .toEqual([2, 2, 1]);
    onePixel.prismStyle.seriesStyles.forEach((style, index) => {
      expect(style.borderThickness.cssPixels).toBeCloseTo(prismThicknessToCssPixels([2, 2, 1][index]), 4);
    });
    expect(redFill.prismStyle.seriesStyles[2].fillColor).toMatchObject({
      rgba: [255, 0, 0, 255], hex: '#ff0000', opacity: 1
    });
    expect(redFill.prismStyle.seriesStyles[2].borderColor.hex).toBe('#000000');
    expect(redBorder.prismStyle.seriesStyles[2].fillColor.hex).toBe('#808080');
    expect(redBorder.prismStyle.seriesStyles[2].borderColor).toMatchObject({
      rgba: [255, 0, 0, 255], hex: '#ff0000', opacity: 1
    });
    expect(redBorder.prismStyle.seriesStyles[2].borderThickness.cssPixels)
      .toBeCloseTo(prismThicknessToCssPixels(2), 4);
    expect(redBorder.prismStyle.seriesStyles.slice(0, 2).map(style => style.borderColor.hex))
      .toEqual(['#000000', '#000000']);
  });

  test.each(['box', 'scatter', 'line'])('native logarithm numbering survives %s import independently of unknown sibling formats', async type => {
    const { makeAxisNumberingFixture } = require('../../test-support/prismAxisNumberingFixture');
    const bytes = await makeAxisNumberingFixture(type, { unknownX: true });
    const imported = await importPrismBuffer(bytes, 'synthetic-axis-numbering.prism');
    expect(imported.prismStyle.axisNumberFormats.primaryY).toEqual({ notation: 'logarithm', code: 3 });
    expect(imported.prismStyle.axisNumberFormats.x).toBeUndefined();
    expect(imported.prismStyle.axisNumberFormats.secondaryY).toBeDefined();
    expect(window.Shared.tableImport.resolvePrismAxisStyle(imported.prismStyle).numberFormats.primaryY.notation).toBe('logarithm');
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismCodec.js');
    const zip = await window.JSZip.loadAsync(bytes);
    const member = Object.keys(zip.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
    const raw = await zip.file(member).async('uint8array');
    const options = { component: type, graphType: type === 'box' ? 'box' : type, tableFormat: type === 'box' ? 'column' : 'xy' };
    const path = '/payload/config/axis/notationY';
    const decimal = window.Shared.prismCodec.patchAxisNumericFields(raw, [{ path, baseline: 'logarithm', value: 'decimal' }], options).after;
    const restored = window.Shared.prismCodec.patchAxisNumericFields(decimal, [{ path, baseline: 'decimal', value: 'logarithm' }], options).after;
    expect(window.Shared.prismBinary.extractAxisNumberFormats(window.Shared.prismBinary.parseOuter(restored)).primaryY.notation).toBe('logarithm');
  });

  test('decodes legacy PZFX axis scale codes and projects logarithmic bounds', () => {
    const reader = require('../../js/shared/prismBinary.js');
    const fixture = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'column_pzfx_pcf.bin');
    const bytes = Uint8Array.from(fs.readFileSync(fixture));
    const baseline = reader.parseOuter(bytes);
    const summaries = baseline.records.filter(record => record.type === 0x0017 && record.size === 60);
    expect(summaries).toHaveLength(3);
    expect(reader.extractAxisScales(baseline)).toEqual({
      x: { type: 'linear', code: 0 },
      primaryY: { type: 'linear', code: 0 },
      secondaryY: { type: 'linear', code: 0 }
    });

    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    [1, 2, 0].forEach((code, index) => data.setUint16(summaries[index].start + 46, code, true));
    const scales = reader.extractAxisScales(reader.parseOuter(bytes));
    expect(scales).toEqual({
      x: { type: 'log', base: 10, code: 1 },
      primaryY: { type: 'log', base: 2, code: 2 },
      secondaryY: { type: 'linear', code: 0 }
    });

    const projected = window.Shared.tableImport.resolvePrismAxisStyle({
      axisScales: scales,
      axisRanges: {
        x: { manual: false, min: -5, max: 20, majorTickInterval: 5, tickStart: -5 },
        primaryY: { manual: false, min: -4, max: 5, majorTickInterval: 1, tickStart: -4 }
      }
    });
    expect(projected.autoRanges.x).toMatchObject({ min: 1e-5, max: 1e20, tickStart: 1e-5 });
    expect(projected.autoRanges.y).toMatchObject({ min: 1 / 16, max: 32, tickStart: 1 / 16 });
  });

  test('decodes Prism bar error-bar styles and logarithmic Y-axis bases', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const read = async file => importPrismBuffer(fs.readFileSync(path.join(controlled, file)), file);
    const boxBaseline = await read('individual-baseline-boxplot-20261027.prism');
    const log2 = await read('individual-baseline-boxplot-log2-yaxis-20261027.prism');
    const log10 = await read('individual-baseline-boxplot-log10-yaxis-20261027.prism');
    const log2Scientific = await read('individual-baseline-boxplot-log2-yaxis-scientific-20261027.prism');
    const barBaseline = await read('individual-baseline-bar-20261027.prism');
    const barWidth = await read('individual-baseline-bar-treated-errorbar-5pt-20261027.prism');
    const barRed = await read('individual-baseline-bar-treated-errorbar-5pt-red-20261027.prism');

    expect(boxBaseline.prismStyle.axisScales).toMatchObject({
      x: { type: 'linear' }, primaryY: { type: 'linear' }, secondaryY: { type: 'linear' }
    });
    expect(log2.prismStyle.axisScales.primaryY).toEqual({ type: 'log', base: 2, code: 2 });
    expect(log10.prismStyle.axisScales.primaryY).toEqual({ type: 'log', base: 10, code: 1 });
    expect(log2.prismStyle.axisNumberFormats.primaryY).toEqual({ notation: 'decimal', code: 0 });
    expect(log2Scientific.prismStyle.axisScales.primaryY).toEqual({ type: 'log', base: 2, code: 2 });
    expect(log2Scientific.prismStyle.axisNumberFormats.primaryY).toEqual({ notation: 'scientific', code: 1 });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(log2Scientific.prismStyle).numberFormats.primaryY)
      .toEqual({ notation: 'scientific', code: 1 });
    expect(log2.prismStyle.axisRanges.primaryY).toMatchObject({ min: 1, max: 4 });
    expect(log10.prismStyle.axisRanges.primaryY).toMatchObject({ min: 0, max: 1 });

    expect(barBaseline.prismStyle.seriesStyles.map(style => style.errorBarThickness.points))
      .toEqual([0.5, 0.5, 0.5]);
    expect(barWidth.prismStyle.seriesStyles.map(style => style.errorBarThickness.points))
      .toEqual([0.5, 0.5, 5]);
    expect(barWidth.prismStyle.seriesStyles.map(style => style.errorBarThickness.cssPixels))
      .toEqual([0.9576 * 0.5 + 0.9592, 0.9576 * 0.5 + 0.9592, 0.9576 * 5 + 0.9592]);
    expect(barRed.prismStyle.seriesStyles.map(style => style.errorColor.hex))
      .toEqual(['#000000', '#000000', '#ff0000']);
    expect(barRed.prismStyle.seriesStyles.map(style => style.errorBarThickness.points))
      .toEqual([0.5, 0.5, 5]);
  });

  test('keeps title font roles when Prism appends series text objects', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', 'scatter-graph.prism');
    const result = await importPrismBuffer(fs.readFileSync(fixturePath), 'scatter-graph.prism');

    expect(result.prismStyle.textObjects.length).toBeGreaterThan(4);
    expect(result.prismStyle.titleTextObjects.map(item => item.fontSize)).toEqual([14, 12, 12]);
    expect(result.prismStyle.axisGeometry).toMatchObject({
      x: { cssPixelsAt96Dpi: 288 },
      y: { cssPixelsAt96Dpi: 192 }
    });
    expect(result.prismStyle.axisThickness.points).toBe(1);
    expect(result.prismStyle.axisTickLengths.x.preset).toBe('normal');
    expect(result.prismStyle.axisTickLengths.y.preset).toBe('normal');
  });

  test('imports extended multi-graph text, axis, and series-style records', async () => {
    const fixtureName = 'scatter-graph.prism';
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', fixtureName);
    const baseline = await importPrismBuffer(fs.readFileSync(fixturePath), fixtureName);
    const variant = await buildPrismGraphRecordVariant(fixtureName);
    const result = await importPrismBuffer(variant, 'extended-graph-records.prism');

    expect(result.prismStyle.title).toBe(baseline.prismStyle.title);
    expect(result.prismStyle.xLabel).toBe(baseline.prismStyle.xLabel);
    expect(result.prismStyle.yLabel).toBe(baseline.prismStyle.yLabel);
    expect(result.prismStyle.titleTextObjects.map(item => ({ fontSize: item.fontSize, bold: item.bold })))
      .toEqual(baseline.prismStyle.titleTextObjects.map(item => ({ fontSize: item.fontSize, bold: item.bold })));
    expect(result.prismStyle.axisGeometry).toEqual(baseline.prismStyle.axisGeometry);
    expect(result.prismStyle.axisTextStyles).toEqual(baseline.prismStyle.axisTextStyles);
    expect(result.prismStyle.seriesStyles.map(style => style.fillColor.hex))
      .toEqual(baseline.prismStyle.seriesStyles.map(style => style.fillColor.hex));
  });

  test('decodes Prism X and Y tick length presets independently', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const baseline = await importPrismBuffer(
      fs.readFileSync(path.join(controlled, 'individual-baseline.prism')),
      'individual-baseline.prism'
    );
    const shortY = await importPrismBuffer(
      fs.readFileSync(path.join(controlled, 'individual-baseline-yaxis-ticklength-short.prism')),
      'individual-baseline-yaxis-ticklength-short.prism'
    );

    expect(baseline.prismStyle.axisTickLengths).toEqual({
      x: { code: 3, storedValue: 3, preset: 'normal', lengthPx: 8 },
      y: { code: 3, storedValue: 3, preset: 'normal', lengthPx: 8 }
    });
    expect(shortY.prismStyle.axisTickLengths).toEqual({
      x: { code: 3, storedValue: 3, preset: 'normal', lengthPx: 8 },
      y: { code: 2, storedValue: 2, preset: 'short', lengthPx: 6 }
    });
  });

  test('scopes axis stroke and tick decoding away from per-series border records', async () => {
    const fixture = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', 'axis-thickness-2pt.prism');
    const zip = await global.JSZip.loadAsync(fs.readFileSync(fixture));
    const member = Object.keys(zip.files).find(name => /^graphs\/.*\/data.bin$/.test(name));
    const reader = window.Shared.prismBinary;
    const binary = await zip.file(member).async('uint8array');
    const outer = reader.parseOuter(binary);
    const baseline = { thickness: reader.extractAxisThickness(outer), ticks: reader.extractAxisTickLengths(outer) };
    const sections = outer.records.filter(record => record.type === 0x8020);
    const samples = [];
    for(const section of sections){
      const children = outer.nodes.get(section.offset).children;
      const stroke = children.find(record => record.type === 0x0023 && record.size === 26);
      const reference = children.find(record => record.type === 0x002A && record.size === 2);
      if(stroke && reference){
        const end = outer.records.find(record => record.offset > section.offset && record.type === 0x4020 && record.depth === section.depth);
        const unrelated = binary.slice(section.offset, end.offset + 2);
        new DataView(unrelated.buffer).setUint16(reference.start - section.offset, 65534, true);
        samples.push(unrelated);
      }
    }
    expect(samples.length).toBeGreaterThan(0);
    const first = sections[0];
    const extended = new Uint8Array(Buffer.concat([Buffer.from(binary.slice(0, first.offset)),
      ...Array.from({ length: 16 }, () => Buffer.from(samples[0])), Buffer.from(binary.slice(first.offset))]));
    const decoded = reader.parseOuter(extended);
    expect(reader.extractAxisThickness(decoded)).toEqual(baseline.thickness);
    expect(reader.extractAxisTickLengths(decoded)).toEqual(baseline.ticks);
    expect(baseline.thickness.points).toBeGreaterThan(0);
  });

  test('decodes controlled Prism frame and directional grid flags', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const read = async file => importPrismBuffer(fs.readFileSync(path.join(controlled, file)), file);
    const baseline = await read('individual-baseline.prism');
    const noChange = await read('individual-baseline-nochange-20261026.prism');
    const frameOnly = await read('individual-baseline-frame-only-20261026.prism');
    const gridOnly = await read('individual-baseline-grid-only-20261026.prism');
    const frameAndGrid = await read('individual-baseline-frame-grid-20261026.prism');

    expect(noChange.prismStyle.axisFrameGrid).toEqual(baseline.prismStyle.axisFrameGrid);
    expect(baseline.prismStyle.axisFrameGrid).toMatchObject({
      showFrame: false,
      gridAxes: { x: false, y: false }
    });
    expect(baseline.prismStyle.axisFrameGrid.gridStyle).toMatchObject({ color: '#000000', transparency: 93.73 });
    expect(frameOnly.prismStyle.axisFrameGrid).toMatchObject({
      showFrame: true,
      gridAxes: { x: false, y: false }
    });
    expect(gridOnly.prismStyle.axisFrameGrid).toMatchObject({
      showFrame: false,
      gridAxes: { x: false, y: true }
    });
    expect(frameAndGrid.prismStyle.axisFrameGrid).toMatchObject({
      showFrame: true,
      gridAxes: { x: false, y: true }
    });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(gridOnly.prismStyle)).toMatchObject({
      showFrame: false,
      showGrid: null,
      gridAxes: { x: false, y: true }
    });
  });

  test.each(['prism', 'pzfx'])('imports the authored native offset gap in %s', async extension => {
    const name = `Axis-decoration-variants.${extension}`;
    const bytes = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled', name));
    const inventory = await importPrismBuffer(bytes, name, {}, { inspectPrismOnly: true, suppressPrismBatch: true });
    const modes = new Map([
      ['01-baseline', 'none'], ['02-mirrored-ticks', 'mirrored'], ['03-inward-ticks', 'inward'],
      ['04-offset-axes', 'offset'], ['05-plain-frame', 'plain']
    ]);
    for (const [title, frameStyle] of modes) {
      const view = inventory.prismImportViews.find(candidate => candidate.title === title);
      expect(view).toBeTruthy();
      const imported = await importPrismBuffer(bytes, name, {}, {
        prismTableId: view.tableId, prismGraphId: view.graphId, suppressPrismBatch: true
      });
      const { presentationControls } = window.Shared.tableImport.resolvePrismAxisStyle(imported.prismStyle);
      expect(presentationControls.axisPresentation2d).toEqual({ frameStyle, axisVisibility: 'both',
        ...(extension === 'prism' ? { scaleBars: { enabled: false, endCaps: false } } : {}),
        ...(frameStyle === 'offset' ? { offset: { mode: 'manual', gapPx: 19.2 } } : {})
      });
    }
  });

  test('imports Cartesian frame styles and hidden axes from shared graph records', async () => {
    // Reproduce the flag combinations from the native variants on a public fixture.
    const fixture = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', 'individual-baseline.prism');
    const zip = await global.JSZip.loadAsync(fs.readFileSync(fixture));
    const member = Object.keys(zip.files).find(name => /^graphs\/.*\/data.bin$/.test(name));
    const reader = window.Shared.prismBinary;
    const original = await zip.file(member).async('uint8array');
    const graph = reader.parseOuter(original);
    const header = graph.records.find(record => record.type === 0x0013 && record.size === 48).start;
    const frame = graph.records.find(record => record.type === 0x00A3 && record.size === 10).start;
    const cases = [
      { mode: 0, frameStyle: 'none' },
      { mode: 0, offset: 2, frameStyle: 'offset' },
      { mode: 1, frameStyle: 'plain' },
      { mode: 2, frameStyle: 'mirrored' },
      { mode: 2, ticks: 8, frameStyle: 'inward' },
      { mode: 2, ticks: 8, flags: 0x28, axisVisibility: 'y', frameStyle: 'none', bars: true },
      { mode: 2, ticks: 8, flags: 0x50, axisVisibility: 'x', frameStyle: 'none', bars: true },
      { mode: 2, ticks: 8, flags: 0x78, axisVisibility: 'neither', frameStyle: 'none', bars: true },
      { mode: 2, ticks: 8, flags: 0x08, axisVisibility: 'y', frameStyle: 'none', bars: false },
      { mode: 2, ticks: 8, flags: 0x10, axisVisibility: 'x', frameStyle: 'none', bars: false },
      { mode: 2, ticks: 8, flags: 0x20, frameStyle: 'inward' }
    ];
    const resolve = window.Shared.tableImport.resolvePrismAxisStyle;
    for(const { mode, offset = 0, ticks = 0, flags = 0, frameStyle, axisVisibility = 'both', bars } of cases){
      const bytes = original.slice();
      const view = new DataView(bytes.buffer);
      bytes[header + 28] = 12 | offset;
      bytes[header + 29] = flags;
      view.setUint16(header + 30, mode, true);
      bytes[header + 47] = ticks;
      view.setUint16(frame + 8, mode, true);
      zip.file(member, bytes);
      const imported = await importPrismBuffer(await zip.generateAsync({ type: 'nodebuffer' }), 'axis-options.prism');
      const { presentationControls } = resolve(imported.prismStyle);
      expect(presentationControls).toEqual({
        showFrame: frameStyle !== 'none' && frameStyle !== 'offset',
        axisPresentation2d: { frameStyle, axisVisibility, ...(bars == null ? {} : { scaleBars: { enabled: bars } }) }
      });
    }
    const bytes = original.slice();
    new DataView(bytes.buffer).setUint16(frame + 8, 2, true);
    expect(reader.extractCartesianAxisPresentation(reader.parseOuter(bytes))).toBeNull();
  });

  test('decodes X and Y tick-label size, bold, and italic settings independently', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const cases = [
      ['individual-baseline.prism', { x: { fontSizePt: 11, bold: true, italic: false }, y: { fontSizePt: 11, bold: true, italic: false } }],
      ['individual-baseline-yaxis-labels-nonbold.prism', { x: { fontSizePt: 11, bold: true, italic: false }, y: { fontSizePt: 11, bold: false, italic: false } }],
      ['individual-baseline-xaxis-labels-nonbold.prism', { x: { fontSizePt: 11, bold: false, italic: false }, y: { fontSizePt: 11, bold: true, italic: false } }],
      ['individual-baseline-yaxis-labels-fontsize-14.prism', { x: { fontSizePt: 11, bold: true, italic: false }, y: { fontSizePt: 14, bold: true, italic: false } }],
      ['individual-baseline-xaxis-labels-fontsize-14.prism', { x: { fontSizePt: 14, bold: true, italic: false }, y: { fontSizePt: 11, bold: true, italic: false } }]
    ];

    for(const [file, expected] of cases){
      const result = await importPrismBuffer(fs.readFileSync(path.join(controlled, file)), file);
      expect(result.prismStyle.axisTextStyles).toEqual(expected);
    }
  });

  test('separates manually fixed Prism ranges from cached automatic ranges', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const read = async file => importPrismBuffer(fs.readFileSync(path.join(controlled, file)), file);
    const baseline = await read('line-graph.prism');
    const yOnly = await read('line-graph-yaxis-range-probe.prism');
    const both = await read('line-graph-axis-range-probe.prism');

    expect(baseline.prismGraphBinary.axisRanges).toMatchObject({
      x: { manual: false, min: 0, max: 10, majorTickInterval: 2, tickStart: 0 },
      primaryY: { manual: false, min: 200, max: 400, majorTickInterval: 50, tickStart: 200 }
    });
    expect(yOnly.prismGraphBinary.axisRanges).toMatchObject({
      x: { manual: false, min: 0, max: 10 },
      primaryY: { manual: true, min: 220, max: 380, majorTickInterval: 40, tickStart: 220 }
    });
    expect(both.prismGraphBinary.axisRanges).toMatchObject({
      x: { manual: true, min: 1, max: 9, majorTickInterval: 2, tickStart: 1 },
      primaryY: { manual: true, min: 220, max: 380, majorTickInterval: 40, tickStart: 220 }
    });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(baseline.prismStyle).ranges).toEqual({});
    expect(window.Shared.tableImport.resolvePrismAxisStyle(baseline.prismStyle).autoRanges).toEqual({
      x: { min: 0, max: 10, tickInterval: 2, tickStart: 0 },
      y: { min: 200, max: 400, tickInterval: 50, tickStart: 200 }
    });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(baseline.prismStyle).tickIntervals).toEqual({ x: 2, y: 50 });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(yOnly.prismStyle).ranges).toEqual({
      y: { min: 220, max: 380, tickInterval: 40, tickStart: 220 }
    });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(yOnly.prismStyle).tickIntervals).toEqual({ x: 2, y: 40 });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(both.prismStyle).ranges).toEqual({
      x: { min: 1, max: 9, tickInterval: 2, tickStart: 1 },
      y: { min: 220, max: 380, tickInterval: 40, tickStart: 220 }
    });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(both.prismStyle).tickIntervals).toEqual({ x: 2, y: 40 });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(yOnly.prismStyle).autoRanges).toEqual({
      x: { min: 0, max: 10, tickInterval: 2, tickStart: 0 }
    });
    expect(window.Shared.tableImport.resolvePrismAxisStyle(both.prismStyle).autoRanges).toEqual({});
  });

  test.each([
    ['automatic', 10, 10],
    ['stale', 2, 10],
    ['negative', 10, 10],
    ['over-threshold', 5, 10],
    ['fractional', 0.2999999999999936, 0.01],
    ['column', 230, 5],
    ['line', 310, 10]
  ])('decodes the independent automatic major spacing authority from native %s', async (name, stored, effective) => {
    const file = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled',
      'axis-major-spacing-' + name + '.prism');
    const zip = await global.JSZip.loadAsync(fs.readFileSync(file));
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const reader = require('../../js/shared/prismBinary.js');
    const outer = reader.parseOuter(await zip.file(
      'graphs/' + documentModel.sheets.graphs[0] + '/data.bin').async('uint8array'));
    expect(reader.extractAxisRanges(outer).primaryY).toMatchObject({
      manual: true, majorTickInterval: stored
    });
    const semantics = reader.extractAxisSemantics(outer);
    expect(semantics.primaryY).toMatchObject({
      mode: 'manual', tickInterval: stored,
      majorTickSpacing: { mode: 'automatic', observation: { tickInterval: effective, tickStart: 0 } }
    });
    expect(semantics.x.majorTickSpacing).toBeUndefined();
    expect(semantics.secondaryY.majorTickSpacing).toBeUndefined();
  });

  for (const [name, count] of [['zero', 0], ['four', 4], ['nine', 9], ['unqualified-origin', null]]) {
    privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
      `projects native automatic minor policy to ordinary controls (${name})`, async () => {
        const file = 'axis-minor-auto-' + name + '.prism';
        const result = await importPrismBuffer(fs.readFileSync(path.join(process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR, file)), file);
        const { tableImport, prismSemanticProjection } = window.Shared;
        const numeric = result.prismStyle.axisMinorTicks.primaryY;
        const legacy = tableImport.resolvePrismAxisStyle(result.prismStyle);
        const projected = tableImport.resolvePrismAxisStyle(result.prismStyle, undefined, { minorDensityAxes: ['y'] });
        expect(legacy.minorTicks.y).toEqual(numeric);
        if (count === null) {
          expect(projected.minorTicks.y).toEqual(numeric);
          expect(result.prismStyle.axisMinorTickDensity).toBeUndefined();
          return;
        }
        expect(result.prismGraphBinary.axisSemantics.primaryY.minorTickDensity.storedSubdivisions).toBe(count);
        expect(result.prismStyle.axisMinorTickDensity).toEqual({ primaryY: { mode: 'automatic', spacing: 'equal', extent: 'full' } });
        expect(projected.minorTicks.y).toEqual({ enabled: true, subdivisions: 'auto', spacing: 'equal', extent: 'full' });
        const destination = {};
        prismSemanticProjection.projectMinorTickSettings(destination, projected.minorTicks.y);
        expect(destination).toEqual({ minorTicks: true, minorTickSubdivisions: 'auto', minorTickSpacing: 'equal', minorTickExtent: 'full' });
        require('../../js/shared/chartStyle.js');
        const state = { x: {}, y: destination };
        for (const component of ['line', 'scatter']) {
          expect(prismSemanticProjection.serializeXYAxisSettings(component, state)).toMatchObject({
            minorTicksY: true, minorTickSubdivisionsY: 'auto', minorTickSpacingY: 'equal', minorTickExtentY: 'full'
          });
        }
        const receipt = prismSemanticProjection.readMinorTickDensityOwner({ sourceAxis: 'primaryY', state: destination,
          minor: projected.minorTicks.y, pathFor: field => `config.axis.${field}Y` });
        expect(receipt.applied.map(row => row.sourcePath)).toEqual([
          'graph.axes.minorTickDensity.primaryY.mode', 'graph.axes.minorTickDensity.primaryY.spacing', 'graph.axes.minorTickDensity.primaryY.extent'
        ]);
        expect(receipt.ambiguous).toEqual([]);
        const stale = prismSemanticProjection.readMinorTickDensityOwner({ sourceAxis: 'primaryY',
          state: { ...destination, minorTickSubdivisions: 4 }, minor: projected.minorTicks.y, pathFor: field => field });
        expect(stale.ambiguous).toHaveLength(1);
        expect(stale.ambiguous[0].sourcePath).toBe('graph.axes.minorTickDensity.primaryY.mode');
      });
  }

  for (const name of ['scatter', 'line', 'box-width']) {
    privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
      `projects native explicit minor policy including partial edge intervals (${name})`, async () => {
        const file = `axis-minor-policy-${name}-explicit-resaved.prism`;
        const result = await importPrismBuffer(fs.readFileSync(path.join(process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR, file)), file);
        const { tableImport, prismSemanticProjection } = window.Shared;
        expect(result.prismStyle.axisMinorTickDensity).toEqual({ primaryY: { mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: 3 } });
        const style = tableImport.resolvePrismAxisStyle(result.prismStyle, undefined, { minorDensityAxes: ['y'] });
        expect(style.minorTicks.y).toEqual({ enabled: true, subdivisions: 3, spacing: 'equal', extent: 'full' });
        const state = {};
        prismSemanticProjection.projectMinorTickSettings(state, style.minorTicks.y);
        expect(state).toEqual({ minorTicks: true, minorTickSubdivisions: 3, minorTickSpacing: 'equal', minorTickExtent: 'full' });
        const receipt = prismSemanticProjection.readMinorTickDensityOwner({ sourceAxis: 'primaryY', state,
          minor: style.minorTicks.y, pathFor: field => `config.axis.${field}Y` });
        expect(receipt.applied.map(row => row.sourcePath)).toEqual([
          'graph.axes.minorTickDensity.primaryY.mode', 'graph.axes.minorTickDensity.primaryY.spacing',
          'graph.axes.minorTickDensity.primaryY.extent', 'graph.axes.minorTickDensity.primaryY.subdivisions'
        ]);
        expect(receipt.ambiguous).toEqual([]);
        const stale = prismSemanticProjection.readMinorTickDensityOwner({ sourceAxis: 'primaryY', state: { ...state, minorTickSubdivisions: 4 },
          minor: style.minorTicks.y, pathFor: field => field });
        expect(stale.ambiguous.map(row => row.sourcePath)).toEqual(['graph.axes.minorTickDensity.primaryY.subdivisions']);
      });
  }

  for (const [name, stored] of [['policy-scatter-count-12', 12], ['effective-line-y-10', 10], ['effective-box-y-12', 12]]) {
    privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
      `projects rendered minor density without replacing stored native count (${name})`, async () => {
        const file = `axis-minor-${name}-resaved.prism`;
        const result = await importPrismBuffer(fs.readFileSync(path.join(process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR, file)), file);
        const { tableImport, prismSemanticProjection } = window.Shared;
        expect(result.prismGraphBinary.axisMinorTicks.primaryY.subdivisions).toBe(stored);
        expect(result.prismGraphBinary.axisSemantics.primaryY.minorTickDensity.storedSubdivisions).toBe(stored);
        expect(result.prismStyle.axisMinorTickDensity).toEqual({ primaryY: { mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: 9 } });
        const style = tableImport.resolvePrismAxisStyle(result.prismStyle, undefined, { minorDensityAxes: ['y'] });
        expect(style.minorTicks.y).toEqual({ enabled: true, subdivisions: 9, spacing: 'equal', extent: 'full' });
        const state = {};
        prismSemanticProjection.projectMinorTickSettings(state, style.minorTicks.y);
        expect(state).toEqual({ minorTicks: true, minorTickSubdivisions: 9, minorTickSpacing: 'equal', minorTickExtent: 'full' });
      });
  }

  test('does not infer automatic major spacing from explicit or unqualified native settings', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const reader = require('../../js/shared/prismBinary.js');
    const read = async name => {
      const zip = await global.JSZip.loadAsync(fs.readFileSync(path.join(controlled, name)));
      const doc = JSON.parse(await zip.file('document.json').async('string'));
      return reader.parseOuter(await zip.file('graphs/' + doc.sheets.graphs[0] + '/data.bin').async('uint8array'));
    };
    const fixed = await read('axis-major-spacing-fixed.prism');
    expect(reader.extractAxisSemantics(fixed).primaryY.majorTickSpacing).toEqual({ mode: 'explicit' });
    const automatic = await read('axis-major-spacing-stale.prism');
    const setting = automatic.records.filter(record => record.type === 0x00a5)[1];
    const segment = reader.axisSegmentsByRole(automatic).get(3);
    const summary = automatic.records.filter(record => record.type === 0x0017 && record.size === 60)[1];
    for (const change of [
      [[setting.start + 4, 0]], // automatic frame
      [[setting.start + 4, 4]], // unverified partial bound mode
      [[setting.start + 6, 32]], // unqualified flags
      [[setting.start + 64, 1], [setting.start + 66, 1]], // log scale
      [[setting.start + 66, 1]], // conflicting scale mirror
      [[segment.start + 26, 0x1000]] // unqualified segmented axis
    ]) {
      const bytes = Buffer.from(automatic.bytes);
      for (const [offset, value] of change) bytes.writeUInt16LE(value, offset);
      expect(reader.extractAxisSemantics(reader.parseOuter(bytes))?.primaryY?.majorTickSpacing).toBeUndefined();
    }
    const mismatched = Buffer.from(automatic.bytes);
    mismatched.writeDoubleLE(31, summary.start + 24);
    expect(reader.extractAxisSemantics(reader.parseOuter(mismatched))?.primaryY?.majorTickSpacing).toBeUndefined();
    const legacy = await read('line-graph-yaxis-range-probe.prism');
    expect(reader.extractAxisSemantics(legacy).primaryY.majorTickSpacing).toBeUndefined();
  });

  test('does not treat missing Prism range values as zero', () => {
    const resolved = window.Shared.tableImport.resolvePrismAxisStyle({
      axisRanges: {
        x: { manual: false, min: null, max: 10, majorTickInterval: 2, tickStart: null },
        primaryY: { manual: true, min: 2, max: 8, majorTickInterval: 2, tickStart: null }
      }
    });

    expect(resolved.ranges).toEqual({ y: { min: 2, max: 8, tickInterval: 2, tickStart: null } });
    expect(resolved.autoRanges).toEqual({});
    expect(resolved.tickIntervals).toEqual({ x: 2, y: 2 });
  });

  test('projects native logarithmic bounds and tick origins to data units once for every adapter', () => {
    const resolved = window.Shared.tableImport.resolvePrismAxisStyle({
      axisScales: { x: { type: 'log', base: 2 }, primaryY: { type: 'log', base: 10 } },
      axisRanges: {
        x: { manual: false, min: -1, max: 3, majorTickInterval: 1, tickStart: -1 },
        primaryY: { manual: true, min: -2, max: 2, majorTickInterval: 1, tickStart: 0 }
      }
    });
    expect(resolved.autoRanges).toEqual({ x: { min: 0.5, max: 8, tickInterval: 1, tickStart: 0.5 } });
    expect(resolved.ranges).toEqual({ y: { min: 0.01, max: 100, tickInterval: 1, tickStart: 1 } });
    expect(resolved.tickIntervals).toEqual({ x: 1, y: 1 });
  });

  test('keeps explicit Prism individual-value subtype for column data', async () => {
    const result = await importPrismFixture('individual-chart.prism');

    expect(result.prismMeta).toMatchObject({
      kind: 'column',
      dataFormat: 'y_single',
      tableClass: 'DataTable',
      graphType: 'strip'
    });
  });

  test('keeps grouped Prism bar charts with individual-value overlays', async () => {
    const result = await importPrismBuffer(
      await buildGroupedBarOverlayFixture(),
      'grouped-bar-overlay.prism'
    );

    expect(result.prismMeta).toMatchObject({
      kind: 'column',
      dataFormat: 'y_single',
      tableClass: 'DataTable',
      graphType: 'bar',
      pointMode: 'overlay'
    });
  });

  test('imports Column Box point visibility independently for each plotted dataset', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled',
      'individual-baseline-boxplot.prism');
    const zip = await global.JSZip.loadAsync(fs.readFileSync(fixturePath));
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const graphId = documentModel.sheets.graphs[0];
    const member = `graphs/${graphId}/data.bin`;
    const binary = new Uint8Array(await zip.file(member).async('uint8array'));
    const reader = require('../../js/shared/prismBinary.js');
    const outer = reader.parseOuter(binary);
    const modes = reader.extractColumnPointModes(outer);
    expect(modes).toHaveLength(3);
    expect(modes.every(item => item.pointsVisible === false)).toBe(true);

    const visibleByDataSet = new Map([[0, false], [1, true], [2, false]]);
    const oldHidden = modes.filter(item => !item.pointsVisible).length;
    const newHidden = Array.from(visibleByDataSet.values()).filter(visible => !visible).length;
    const graph = outer.records.find(record => record.type === 0x0013);
    binary[graph.start + 26] += newHidden - oldHidden;
    const styleRecords = reader.locateSeriesStyleFields(outer);
    modes.forEach(item => {
      binary[styleRecords[item.dataSetIndex].styleRecordStart + 125]
        = visibleByDataSet.get(item.dataSetIndex) ? 6 : 0;
    });
    zip.file(member, binary);
    const variant = await zip.generateAsync({ type: 'nodebuffer' });
    const result = await importPrismBuffer(variant, 'column-box-mixed-point-visibility.prism');

    expect(result.prismMeta).toMatchObject({ graphType: 'box', pointMode: 'overlay' });
    expect(result.prismGraphBinary.columnPointModes.map(item => item.pointsVisible))
      .toEqual([false, true, false]);
    expect(result.prismStyle.seriesStyles.map(item => item.pointsVisible))
      .toEqual([false, true, false]);
  });

  test('captures explicit Prism violin subtype for column data', async () => {
    const result = await importPrismFixture('violin-chart.prism');

    expect(result.prismMeta).toMatchObject({
      kind: 'column',
      dataFormat: 'y_single',
      tableClass: 'DataTable',
      graphType: 'violin'
    });
  });

  test('captures Prism violin subtype variant for column data', async () => {
    const result = await importPrismFixture('violin-chart2.prism');

    expect(result.prismMeta).toMatchObject({
      kind: 'column',
      dataFormat: 'y_single',
      tableClass: 'DataTable',
      graphType: 'violin'
    });
  });

  test.each([false, true])('imports column bars and observation overlays with independent direction and orientation (flipped=%s)', async flipped => {
    const { makeColumnBarFixture } = require('../../test-support/prismColumnBarFixture');
    for (const overlay of [false, true]) {
      const imported = await importPrismBuffer(await makeColumnBarFixture({ overlay, flipped }), 'column-bar.prism');
      expect(imported.prismMeta).toMatchObject({ graphType: 'bar', flipAxes: flipped,
        pointMode: overlay ? 'overlay' : 'none' });
      expect(imported.prismStyle).toMatchObject({ graphType: 'bar', flipAxes: flipped,
        barErrorMode: overlay ? 'both' : 'upper', barSummary: 'mean-sd' });
      expect(imported.prismGraphBinary.categoricalRowsAsObservations).toBe(false);
    }
  });

  test.each([
    ['individual-baseline-bar.prism', 'bar', 'none'],
    ['individual-baseline-bar-plus-individual-value-overlay.prism', 'bar', 'overlay'],
    ['individual-baseline-boxplot.prism', 'box', 'none']
  ])('distinguishes Prism %s as a %s graph', async (file, graphType, pointMode) => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', file);
    const result = await importPrismBuffer(fs.readFileSync(fixturePath), file);

    expect(result.prismMeta).toMatchObject({
      kind: 'column',
      component: 'box',
      graphType,
      graphTypeSource: 'pcff-record',
      pointMode
    });
    expect(result.prismStyle.graphType).toBe(graphType);
    expect(result.prismStyle.seriesPlotTypes.map(item => item.graphType)).toEqual(Array(3).fill(graphType));
    expect(result.prismGraphBinary.columnGraphType).toBe(graphType);
  });

  test('matches XY series styles by Prism dataset index and decodes line widths', async () => {
    const controlled = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled');
    const read = async file => importPrismBuffer(fs.readFileSync(path.join(controlled, file)), file);
    const baseline = await read('line-graph.prism');
    const onePoint = await read('line-graph-mean-reaction-time-line-1pt-thickness.prism');
    const fourPoint = await read('line-graph-mean-reaction-time-line-4pt-thickness.prism');
    const red = await read('line-graph-mean-reaction-time-line-red.prism');
    const byTitle = result => Object.fromEntries(result.prismStyle.seriesStyles
      .map(series => [series.dataSetTitle, series]));
    const expectedShapes = {
      'Mean reaction time': { dataSetIndex: 0, shape: 'circle' },
      'Median reaction time': { dataSetIndex: 1, shape: 'square' },
      '25th percentile': { dataSetIndex: 2, shape: 'triangle-up' }
    };
    const expectedWidth = (points, mode, encodedValue) => ({
      encodedValue,
      points,
      mode,
      cssPixels: prismThicknessToCssPixels(points)
    });

    expect(baseline.prismMeta.component).toBe('line');
    [baseline, onePoint, fourPoint, red].forEach(result => {
      expect(byTitle(result)).toMatchObject(expectedShapes);
    });
    expect(Object.fromEntries(Object.entries(byTitle(baseline))
      .map(([title, series]) => [title, series.lineThickness])))
      .toEqual(Object.fromEntries(Object.keys(expectedShapes)
        .map(title => [title, expectedWidth(0.5, 'automatic', 8)])));
    expect(byTitle(onePoint)['Median reaction time'].lineThickness)
      .toEqual(expectedWidth(1, 'explicit', 9));
    expect(byTitle(fourPoint)['Median reaction time'].lineThickness)
      .toEqual(expectedWidth(4, 'explicit', 12));
    expect(byTitle(onePoint)['Mean reaction time'].lineThickness)
      .toEqual(expectedWidth(0.5, 'automatic', 8));
    expect(byTitle(fourPoint)['25th percentile'].lineThickness)
      .toEqual(expectedWidth(0.5, 'automatic', 8));
    expect(byTitle(red)['Median reaction time'].lineColor.hex).toBe('#ff0000');
    expect(byTitle(red)['Mean reaction time'].lineColor.hex).toBe('#000000');
    expect(byTitle(red)['25th percentile'].lineColor.hex).toBe('#000000');
  });

  test('maps parts-of-whole PZFX files into pie grid rows', async () => {
    const result = await importPrismFixture('parts_of_whole.pzfx');

    expect(alertSpy).not.toHaveBeenCalled();
    expect(result.prismMeta).toMatchObject({
      kind: 'pie',
      dataFormat: 'y_single',
      tableClass: 'PZFXTable',
      valueTitles: ['# of seeds']
    });
    expect(result.importedRows).toEqual([
      ['Category', '# of seeds', 'Expected'],
      ['Round and yellow', '315', ''],
      ['Round and green', '108', ''],
      ['Angular and yellow', '101', ''],
      ['Angular and green', '32', '']
    ]);
  });

  test('matches single-table PZFX styles to the equivalent Prism graph', async () => {
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx');
    const names = [
      'individual-baseline',
      'individual-baseline-axes-thickness-3pt',
      'individual-baseline-bar',
      'individual-baseline-boxplot',
      'individual-baseline-violin',
      'individual-baseline-boxplot-treated-border-red',
      'line-graph-mean-reaction-time-line-red',
      'pie-chart-import-outer-border-off-20261026'
    ];
    const seriesStyle = style => (style.seriesStyles || []).map(series => ({
      title: series.dataSetTitle,
      symbolSize: series.symbolSize,
      shape: series.shape,
      symbolColor: series.symbolColor?.hex,
      errorColor: series.errorColor?.hex,
      lineColor: series.lineColor?.hex,
      lineThickness: series.lineThickness?.points,
      fillColor: series.fillColor?.hex,
      borderColor: series.borderColor?.hex,
      borderThickness: series.borderThickness?.points
    }));

    for(const name of names){
      const prism = await importPrismBuffer(
        fs.readFileSync(path.join(fixtureDir, `${name}.prism`)), `${name}.prism`
      );
      const pzfx = await importPrismBuffer(
        fs.readFileSync(path.join(fixtureDir, `${name}.pzfx`)), `${name}.pzfx`
      );

      expect(pzfx.prismMeta.graphType).toBe(prism.prismMeta.graphType);
      expect(pzfx.prismMeta.graphTypeSource).toBe(prism.prismMeta.graphTypeSource);
      expect(pzfx.prismStyle.title).toBe(prism.prismStyle.title);
      expect(pzfx.prismStyle.axisRanges).toEqual(prism.prismStyle.axisRanges);
      expect(pzfx.prismStyle.axisNumberFormats).toEqual(prism.prismStyle.axisNumberFormats);
      expect(pzfx.prismStyle.axisGeometry).toEqual(prism.prismStyle.axisGeometry);
      expect(pzfx.prismStyle.axisThickness).toEqual(prism.prismStyle.axisThickness);
      expect(pzfx.prismStyle.axisTickLengths).toEqual(prism.prismStyle.axisTickLengths);
      expect(pzfx.prismStyle.axisTextStyles).toEqual(prism.prismStyle.axisTextStyles);
      expect(pzfx.prismStyle.pieSlices).toEqual(prism.prismStyle.pieSlices);
      expect(pzfx.prismStyle.pieBorder).toEqual(prism.prismStyle.pieBorder);
      expect(seriesStyle(pzfx.prismStyle)).toEqual(seriesStyle(prism.prismStyle));
      if(name === 'line-graph-mean-reaction-time-line-red'){
        for(const style of [prism.prismStyle, pzfx.prismStyle]){
          expect(style.seriesStyles.map(series => [series.dataSetTitle, series.shape])).toEqual([
            ['Mean reaction time', 'circle'],
            ['Median reaction time', 'square'],
            ['25th percentile', 'triangle-up']
          ]);
        }
      }
      expect(pzfx.importedRows).toEqual(prism.importedRows);
      expect(pzfx.prismUnassociatedBinary).toBeNull();
    }
  });

  const rowIndexWitness = process.env.GRAPHITIX_PRISM_ROW_INDEX_DIR;
  privateWitnessTest(test, 'GRAPHITIX_PRISM_ROW_INDEX_DIR', 'directory', DIRECTORY_WITNESS_REASON)('recognizes the native numeric row-index graph without admitting histogram result datasets', async () => {
    for(const name of ['03-original.pzfx', '03-modern.prism', '03-resaved.pzfx']){
      const buffer = fs.readFileSync(path.join(rowIndexWitness, name));
      const index = await importPrismBuffer(buffer, name, {}, { inspectPrismOnly: true });
      const graph = index.prismImportViews.find(view => view.prismMeta?.supported);
      expect(graph?.prismMeta).toMatchObject({ component: 'line', tableType: 'column' });
      expect(index.prismImportViews.filter(view => view.prismMeta?.supported)).toHaveLength(1);
      const selected = await importPrismBuffer(buffer, name, {}, { prismGraphId: graph.graphId });
      expect(selected.importedRows).toHaveLength(1051);
      expect(selected.importedRows[0]).toEqual(['X', 'V620R01']);
      expect(selected.importedRows.slice(1).every(row => row[0] === '')).toBe(true);
      expect(selected.importedRows[1][1]).toBe('2479');
      expect(selected.importedRows[1050][1]).toBe('40');
      expect(selected.prismStyle.seriesConnections).toHaveLength(1);
      expect(selected.prismStyle.seriesConnections[0].connectLines).toBe(false);
      if(name.endsWith('.prism')){
        const zip = await window.JSZip.loadAsync(buffer);
        const member = `graphs/${graph.graphId}/data.bin`;
        const bytes = await zip.file(member).async('uint8array');
        const plot = window.Shared.prismBinary.parseOuter(bytes).records.find(record => record.type === 0x8028 && record.size === 144);
        expect(plot).toBeTruthy();
        new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint16(plot.start + 112, 0x8840, true);
        zip.file(member, bytes);
        const rejected = await importPrismBuffer(await zip.generateAsync({type:'nodebuffer'}), name, {}, { inspectPrismOnly: true });
        expect(rejected.prismImportViews.find(view => view.graphId === graph.graphId)?.prismMeta.supported).toBe(false);
      }
    }
  });

  const decayWitness = process.env.GRAPHITIX_PRISM_DECAY_BANDS_FIXTURE;
  privateWitnessTest(test, 'GRAPHITIX_PRISM_DECAY_BANDS_FIXTURE', 'file', PRIVATE_WITNESS_REASON)('projects native observations independently of a recomputed confidence-band plot', async () => {
    const buffer = fs.readFileSync(decayWitness);
    const imported = await importPrismBuffer(buffer, 'confidence-bands.prism', {}, { inspectPrismOnly: true });
    const graph = imported.prismImportViews.find(view => view.graphId && view.prismMeta?.supported);
    expect(graph?.prismMeta).toMatchObject({ component: 'scatter', graphTypeSource: 'verified-native-decay-recomputed' });
    const selected = await importPrismBuffer(buffer, 'confidence-bands.prism', {}, { prismGraphId: graph.graphId });
    expect(selected.prismNativeFitRecipe).toMatchObject({ modelId: 'onePhaseDecay', confidenceBand: 'confidence', confidenceLevel: 95 });
    expect(selected.prismStyle.seriesPlotTypes).toHaveLength(1);
    expect(selected.prismStyle.seriesStyles).toHaveLength(1);
    expect(selected.prismMeta.partialNativePresentation).toBe(false);
    const zip = await window.JSZip.loadAsync(buffer);
    const member = `graphs/${graph.graphId}/data.bin`;
    const bytes = await zip.file(member).async('uint8array');
    const outer = window.Shared.prismBinary.parseOuter(bytes);
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const observed = outer.records.find(record => record.type === 0x8028
      && data.getUint16(record.start, true) === Number(selected.prismNativeFitRecipe.observedPlotIds[0]));
    expect(observed).toBeTruthy();
    // Unknown *source* presentation must not acquire authority from the fit recipe.
    data.setUint16(observed.start + 10, 0xffff, true);
    zip.file(member, bytes);
    const changed = await importPrismBuffer(await zip.generateAsync({type:'nodebuffer'}), 'confidence-bands-invalid.prism', {}, { inspectPrismOnly: true });
    expect(changed.prismImportViews.find(view => view.graphId === graph.graphId)?.prismMeta.supported).toBe(false);
  });

  test('matches derived Prism graph series to their source tables without losing per-series styles', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx', 'testnew.prism');
    const buffer = fs.readFileSync(fixturePath);
    const index = await importPrismBuffer(buffer, 'testnew.prism', {}, {
      inspectPrismOnly: true
    });
    const inspectTable = title => {
      const table = index.prismTables.find(item => item.title === title);
      expect(table).toBeTruthy();
      return importPrismBuffer(buffer, 'testnew.prism', {}, {
        inspectPrismOnly: true,
        prismTableId: table.id
      });
    };
    const [xy, grouped, scatter, survival] = await Promise.all([
      inspectTable('XY: Entering replicate data'),
      inspectTable('Grouped: Entering replicate data'),
      inspectTable('Data 6'),
      inspectTable('Survival: Two groups')
    ]);

    const zip = await global.JSZip.loadAsync(buffer);
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const graphSheets = await Promise.all(documentModel.sheets.graphs.map(async id => ({
      id,
      ...JSON.parse(await zip.file(`graphs/${id}/sheet.json`).async('string'))
    })));
    const selectedXyGraph = graphSheets.find(graph => graph.title === 'XY: Entering replicate data');
    const selectedSurvivalGraph = graphSheets.find(graph => graph.title === 'Survival: Two groups');
    const selectedGraphImport = await importPrismBuffer(buffer, 'testnew.prism', {}, {
      inspectPrismOnly: true,
      prismGraphId: selectedXyGraph.id
    });
    const selectedSurvivalImport = await importPrismBuffer(buffer, 'testnew.prism', {}, {
      prismTableId: '5BA543B9-237C-4676-80A0-7C11FDBA76A1',
      prismGraphId: selectedSurvivalGraph.id,
      componentKey: 'survival'
    });
    expect(xy.prismGraphAssociation).toMatchObject({ status: 'matched', method: 'native-source-lineage' });
    expect(xy.prismGraphAssociation.ignoredDerivedDataSetIds).toEqual(selectedXyGraph.inputDataSets.slice(2));
    expect(selectedGraphImport).toMatchObject({
      prismTableTitle: 'XY: Entering replicate data',
      prismGraphAssociation: { status: 'matched', method: 'native-source-lineage', graphSheetId: selectedXyGraph.id }
    });
    expect(xy.prismMeta).toMatchObject({
      component: 'scatter', graphType: 'scatter',
      graphTypeSource: 'verified-native-4pl-recomputed', partialNativePresentation: false
    });
    expect(xy.prismMeta.unsupportedOverlayReason).toBe('');
    expect(xy.prismNativeFitRecipe).toMatchObject({
      analysisId: 'B54D8CD0-1E73-44AC-AA7B-7890C3A5BFC4',
      modelId: 'doseResponse4pl', xScale: 'raw-concentration', method: 'ols',
      parameterConfidenceMethod: 'profile-likelihood', confidenceLevel: 95,
      datasetIds: [
        '8A86F10D-90B5-426F-B09A-D792BC48ADC3',
        '206EAA55-5478-4851-8F42-F602C6BAFD60'
      ], curvePointCount: 1000
    });
    expect(xy.prismNativeFitRecipe.initialValuesByDataset).toMatchObject({
      '8A86F10D-90B5-426F-B09A-D792BC48ADC3': { Bottom: 39.5, Top: 107.33333333333333,
        IC50: 11.429999999999996, HillSlope: 1 },
      '206EAA55-5478-4851-8F42-F602C6BAFD60': { Bottom: 31.333333333333332, Top: 82.5,
        IC50: 15.888888888888886, HillSlope: 1 }
    });
    expect(xy.prismNativeFitRecipe.fittedPlotIds).toHaveLength(2);
    expect(selectedGraphImport.prismNativeFitRecipe).toEqual(xy.prismNativeFitRecipe);
    expect(xy.prismStyle.seriesPlotTypes).toHaveLength(2);
    // Native result points stay out of the editable table; Scatter recomputes
    // both fitted curves with the source-bound initial values above.
    expect(xy.prismNativeFitRecipe.observedSourceDatasetIds).toEqual(xy.prismNativeFitRecipe.datasetIds);
    expect(xy.prismNativeFitRecipe.observedPlotIds).toHaveLength(2);
    expect(xy.prismStyle).toMatchObject({
      title: 'XY: Entering replicate data',
      xLabel: 'Hours',
      yLabel: 'YTitle',
      graphTitleVisible: true,
      axisRanges: { x: { max: 80 }, primaryY: { max: 150 } }
    });
    expect(xy.prismStyle.seriesStyles.map(item => [item.dataSetTitle, item.shape]))
      .toEqual([['Control', 'circle'], ['Treated', 'square']]);

    expect(grouped.prismMeta).toMatchObject({
      component: 'box', graphType: 'strip', graphTypeSource: 'pcff-record'
    });
    expect(grouped.prismTables.find(table => table.title === 'Grouped: Entering replicate data')?.prismMeta)
      .toMatchObject({ component: 'box', graphType: 'strip', graphTypeSource: 'pcff-record' });
    expect(grouped.prismStyle.graphType).toBe('strip');
    expect(grouped.prismStyle.seriesPlotTypes.map(item => item.graphType)).toEqual(['strip', 'strip']);
    expect(grouped.prismStyle.datasetPresentation.map(item => [item.dataSetId, item.plotObjectId]))
      .toEqual(grouped.prismStyle.seriesStyles.map(item => [item.dataSetId, String(item.plotObjectId)]));

    expect(scatter.prismGraphAssociation).toMatchObject({ status: 'matched', method: 'dataset-ids' });
    expect(scatter.prismStyle.yLabel).toBe('YTitle');
    expect(scatter.prismStyle.seriesStyles.map(item => [item.dataSetTitle, item.shape]))
      .toEqual([['Negative', 'circle'], ['Positive', 'square']]);
    expect(scatter.prismStyle.axisRanges).toMatchObject({ x: { max: 100 }, primaryY: { min: -100, max: 300 } });

    expect(survival.prismGraphAssociation).toMatchObject({
      status: 'matched', method: 'verified-native-survival-recomputed',
      graphSheetId: 'E5652A45-54B5-45EB-A053-E348B46143C5'
    });
    expect(survival.prismStyle).toMatchObject({
      title: 'Survival: Two groups',
      xLabel: 'Days elapsed',
      yLabel: 'Probability of Survival',
      graphTitleVisible: true,
      axisRanges: { x: { max: 200 }, primaryY: { max: 110 } }
    });
    expect(survival.prismStyle.seriesStyles.map(item => item.dataSetTitle)).toEqual(['Control', 'Treated']);
    expect(survival.prismStyle.seriesStyles.map(item => [item.dataSetTitle, item.lineColor.hex]))
      .toEqual([['Control', '#000000'], ['Treated', '#a0a0a4']]);
    expect(survival.prismStyle.seriesStyles[1].barBoxBorderColor.hex).toBe('#a0a0a4');
    expect(survival.prismImportViews.find(view => view.graphId === survival.prismGraphId)?.prismMeta)
      .toMatchObject({ component: 'survival', supported: true,
        graphTypeSource: 'verified-native-survival-recomputed', nativeLineageStatus: 'analysis-derived',
        prismNativeSurvivalGraphPlan: {
          analysisId: '791F6B81-B301-48E0-9904-34E810B8F9AB',
          sourceDatasetIds: [
            '2068CF92-9C1E-4A64-81A9-1142A9F54E85',
            '337B8FD7-2BB7-47E9-A5DF-4CDE8198FEE4'
          ],
          resultDatasetIds: [
            'CEB37888-3F0E-4FF3-B04C-48B168CA4AAB',
            '82C40FA9-3512-41C0-A007-C31A3FE10F29'
          ],
          settings: { showCensoredSubjects: true, showRiskTable: false,
            errorBars: 'NONE', probabilityAs: 'PERCENTAGE' }
        }
      });
    expect(survival.prismImportViews.find(view => view.graphId === survival.prismGraphId)?.viewDataSetIds)
      .toEqual([
        '2068CF92-9C1E-4A64-81A9-1142A9F54E85',
        '337B8FD7-2BB7-47E9-A5DF-4CDE8198FEE4'
      ]);
    expect(selectedSurvivalImport).toMatchObject({
      prismGraphId: selectedSurvivalGraph.id,
      prismGraphAssociation: { method: 'verified-native-survival-recomputed' },
      prismMeta: { component: 'survival', graphTypeSource: 'verified-native-survival-recomputed' }
    });
    expect(selectedSurvivalImport.importedRows).toHaveLength(17);
    expect(selectedSurvivalImport.importedRows[0]).toEqual(expect.arrayContaining(['Control']));
    expect(selectedSurvivalImport.importedRows.some(row =>
      row.includes('CEB37888-3F0E-4FF3-B04C-48B168CA4AAB')
      || row.includes('82C40FA9-3512-41C0-A007-C31A3FE10F29'))).toBe(false);
  });

  test.each([
    ['unsupported event encoding', parameters => { parameters.content.data.eventCode = 2; }],
    ['unsupported censor markers', parameters => { parameters.content.graph.showCensoredSubjects = 1; }],
    ['unsupported confidence display', parameters => { parameters.content.graph.errorBars = 'ASYMMETRICAL'; }],
    ['unrecognized calculation option', parameters => { parameters.content.calc.extraOption = true; }]
  ])('keeps derived Survival graphs read-only for %s', async (_label, mutate) => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx', 'testnew.prism');
    const zip = await window.JSZip.loadAsync(fs.readFileSync(fixturePath));
    const parametersPath = 'analyses/791F6B81-B301-48E0-9904-34E810B8F9AB/parameters.json';
    const parameters = JSON.parse(await zip.file(parametersPath).async('string'));
    mutate(parameters);
    zip.file(parametersPath, JSON.stringify(parameters));
    const changed = await zip.generateAsync({ type: 'nodebuffer' });
    const imported = await importPrismBuffer(changed, 'testnew-unsupported-survival.prism', {}, {
      inspectPrismOnly: true, suppressPrismBatch: true
    });
    const graph = imported.prismImportViews.find(view =>
      view.graphId === 'E5652A45-54B5-45EB-A053-E348B46143C5');
    expect(graph?.prismMeta).toMatchObject({ supported: false, component: '',
      nativeLineageStatus: 'analysis-derived' });
  });

  test.each([
    ['weighted fit', parameters => { parameters.content.method.weighting.type = 'SD'; }],
    ['non-profile intervals', parameters => { parameters.content.confidence.ciMethod = 'WALD'; }],
    ['fixed parameter constraints', parameters => { parameters.content.model.constraints.IC50 = { type: 'GREATER', value: 0 }; }],
    ['unbound initial values', parameters => {
      parameters.content.model.initialValues.Bottom[0].dataSet.col.uid = 'foreign-dataset';
    }]
  ])('keeps a mixed source/derived graph unsupported for %s', async (_label, mutate) => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx', 'testnew.prism');
    const zip = await global.JSZip.loadAsync(fs.readFileSync(fixturePath));
    const analysisPath = 'analyses/B54D8CD0-1E73-44AC-AA7B-7890C3A5BFC4/parameters.json';
    const parameters = JSON.parse(await zip.file(analysisPath).async('string'));
    mutate(parameters);
    zip.file(analysisPath, JSON.stringify(parameters));
    const changed = await zip.generateAsync({ type: 'nodebuffer' });
    const imported = await importPrismBuffer(changed, 'testnew-unsupported-fit.prism', {}, {
      inspectPrismOnly: true, suppressPrismBatch: true
    });
    const fitGraph = imported.prismImportViews.find(view => view.graphId === 'A127EB19-7B33-449C-B679-454FEE6E0D9C');
    expect(fitGraph?.prismMeta?.supported).toBe(false);
    expect(fitGraph?.prismMeta?.component).toBe('');
    expect(imported.prismNativeGraphInventory.some(graph => graph.graphId === fitGraph?.graphId)).toBe(true);
  });

  test.each([true, false])('persists Prism style receipts for their owner (active=%s)', async ownerActive => {
    const buffer = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx', 'testnew.prism'));
    const previousLifecycle = window.Shared.componentLifecycle;
    const previousHot = window.Shared.hot;
    const calls = [];
    const persist = jest.fn(() => { calls.push('persist'); return true; });
    const payloadPatch = { config: { title: 'Imported title', fontStyles: { yTitle: { fontStyle: 'italic' } } } };
    const styleHandler = jest.fn(() => { calls.push('style'); return { payloadPatch }; });
    const onOwnerInactive = jest.fn(() => {
      calls.push('inactive');
      return { payloadPatch: { config: { grouped: true } } };
    });
    const scheduleDraw = jest.fn(() => calls.push('draw'));
    window.Shared.componentLifecycle = { persistOwnedUserState: persist };
    window.Shared.hot = {
      beginOwnerProjectionTransaction: () => ({ tabId: 'prism-style-owner' }),
      isOwnerProjectionTransactionOwnerActive: () => ownerActive,
      isOwnerProjectionTransactionCurrent: () => true,
      runOwnerProjectionMutation: (_transaction, callback) => callback(),
      endOwnerProjectionTransaction: () => {},
      awaitOwnerProjectionPaint: async () => {}
    };
    try{
      await importPrismBuffer(buffer, 'testnew.prism', {}, {
        prismTableId: 'CCDF34B2-7AA7-4240-BA3D-BC85F813BA84', componentKey: 'scatter',
        onPrismStyle: styleHandler, onOwnerInactive, scheduleDraw
      });
      expect(persist).toHaveBeenCalledTimes(1);
      expect(styleHandler).toHaveBeenCalledTimes(1);
      expect(styleHandler).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
        tabId: 'prism-style-owner', ownerActive, prismMeta: expect.any(Object)
      }));
      expect(calls).toEqual(ownerActive ? ['style', 'persist', 'draw'] : ['style', 'inactive', 'persist']);
      expect(persist).toHaveBeenCalledWith('scatter', { tabId: 'prism-style-owner' },
        expect.objectContaining({ tabId: 'prism-style-owner', origin: 'import',
          payloadPatch: ownerActive ? payloadPatch : { config: { ...payloadPatch.config, grouped: true } } }));
    }finally{
      window.Shared.componentLifecycle = previousLifecycle;
      window.Shared.hot = previousHot;
    }
  });

  test('emits decoded and field-level Prism application receipts only when opted in', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx', 'testnew.prism');
    const buffer = fs.readFileSync(fixturePath);
    const consoleSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const styleHandler = jest.fn(() => true);
    window.Shared.hot = {
      beginOwnerProjectionTransaction: () => ({ tabId: 'prism-trace-owner' }),
      isOwnerProjectionTransactionOwnerActive: () => true,
      isOwnerProjectionTransactionCurrent: () => true,
      runOwnerProjectionMutation: (_transaction, callback) => callback(),
      endOwnerProjectionTransaction: () => {},
      awaitOwnerProjectionPaint: async () => {}
    };
    try{
      await importPrismBuffer(buffer, 'testnew.prism', {}, {
        inspectPrismOnly: true
      });
      expect(consoleSpy).not.toHaveBeenCalled();
      expect(window.Shared.tableImport.setPrismImportTrace(true)).toBe(true);
      await importPrismBuffer(buffer, 'testnew.prism', {}, {
        prismTableId: 'CCDF34B2-7AA7-4240-BA3D-BC85F813BA84',
        componentKey: 'scatter',
        onPrismStyle: styleHandler
      });
      expect(styleHandler).toHaveBeenCalledTimes(1);
      const records = consoleSpy.mock.calls
        .filter(([message]) => message === '[Graphitix Prism import trace]')
        .map(([, record]) => record);
      expect(records.map(record => record.event)).toEqual(['started', 'decoded', 'application']);
      expect(records[1]).toMatchObject({
        association: { status: 'matched', method: 'dataset-ids' },
        decodedGroups: expect.arrayContaining(['ranges', 'seriesStyles']),
        parameters: { labels: { y: 'YTitle' } }
      });
      expect(records[2]).toMatchObject({
        status: 'unverified', component: 'scatter',
        handlerAcceptedGroups: [], handlerAcceptedParameters: null,
        fieldFidelity: expect.arrayContaining([
          expect.objectContaining({
            nativePath: 'graph.axes.ranges.x.max',
            status: 'unverified',
            reason: 'legacy-handler-receipt-without-fields',
            targetOwnerTabId: 'prism-trace-owner'
          }),
          expect.objectContaining({
            nativePath: 'graph.seriesStyles[0].shape',
            status: 'unverified'
          })
        ])
      });
    }finally{
      window.Shared.tableImport.setPrismImportTrace(false);
      consoleSpy.mockRestore();
      delete window.Shared.hot;
    }
  });

  test('reports decoded properties without a mapping without assigning a fictitious editor', () => {
    const fields = window.Shared.tableImport.buildPrismFieldFidelity({
      graphType: 'bar', categoriesBottomUp: false,
      newDecoration: { enabled: true }, sourceSheetName: 'Native sheet'
    });
    expect(fields.map(({ nativePath, status, GraphitixConfigPath }) =>
      [nativePath, status, GraphitixConfigPath])).toEqual([
      ['graph.graphType', 'decoded', null],
      ['graph.categoriesBottomUp', 'decoded', null],
      ['graph.newDecoration.enabled', 'decoded', null]
    ]);
  });

  test('keeps explicit applied and unsupported Prism fields distinct', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx', 'testnew.prism');
    const buffer = fs.readFileSync(fixturePath);
    const consoleSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const previousLifecycle = window.Shared.componentLifecycle;
    window.Shared.tableImport.setPrismImportTrace(true);
    window.Shared.componentLifecycle = {
      ...previousLifecycle,
      persistOwnedUserState: () => true
    };
    window.Shared.hot = {
      beginOwnerProjectionTransaction: () => ({ tabId: 'prism-field-owner' }),
      isOwnerProjectionTransactionOwnerActive: () => true,
      isOwnerProjectionTransactionCurrent: () => true,
      runOwnerProjectionMutation: (_transaction, callback) => callback(),
      endOwnerProjectionTransaction: () => {},
      awaitOwnerProjectionPaint: async () => {}
    };
    try{
      await importPrismBuffer(buffer, 'testnew.prism', {}, {
        prismTableId: 'CCDF34B2-7AA7-4240-BA3D-BC85F813BA84',
        componentKey: 'scatter',
        onPrismStyle: () => window.Shared.tableImport.createPrismImportReceipt({
          ownerTabId: 'prism-field-owner',
          applied: [{ sourcePath: 'graph.axes.ranges.x.max', value: 80,
            targetPath: 'config.axisRanges.x.max', evidence: { kind: 'state-readback' } }],
          unsupported: [{ sourcePath: 'graph.seriesStyles[0].shape', reason: 'fixture-negative-case' }],
          ambiguous: [{ sourcePath: 'graph.axes.frameGrid.gridAxes', reason: 'asymmetric-grid-not-representable' }]
        })
      });
      const application = consoleSpy.mock.calls
        .map(([, record]) => record)
        .find(record => record.event === 'application');
      expect(application.fieldFidelity).toEqual(expect.arrayContaining([
        expect.objectContaining({ nativePath: 'graph.axes.ranges.x.max', status: 'applied',
          GraphitixConfigPath: 'config.axisRanges.x.max', appliedValue: 80 }),
        expect.objectContaining({ nativePath: 'graph.seriesStyles[0].shape', status: 'unsupported',
          reason: 'fixture-negative-case' }),
        expect.objectContaining({ nativePath: 'graph.axes.frameGrid.gridAxes.x', status: 'ambiguous',
          reason: 'asymmetric-grid-not-representable' })
      ]));
      expect(application.handlerAcceptedGroups).toEqual(['ranges']);
    }finally{
      window.Shared.tableImport.setPrismImportTrace(false);
      consoleSpy.mockRestore();
      window.Shared.componentLifecycle = previousLifecycle;
      delete window.Shared.hot;
    }
  });

  test('matches PZFX graphs across multiple templates only by a unique table title', async () => {
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx');
    const target = fs.readFileSync(path.join(fixtureDir, 'individual-baseline.pzfx'));
    const unrelated = fs.readFileSync(path.join(fixtureDir, 'line-graph-mean-reaction-time-line-red.pzfx'));
    const distinctTemplate = await importPrismBuffer(
      appendPzfxTemplate(target, unrelated), 'multi-template-distinct.pzfx'
    );
    expect(distinctTemplate.prismMeta.graphType).toBe('strip');
    expect(distinctTemplate.prismMeta.graphTypeSource).toBe('pcff-record');
    expect(distinctTemplate.prismStyle.seriesStyles.map(item => item.dataSetTitle))
      .toEqual(['Untreated', 'Placebo', 'Treated']);

    const duplicateTemplate = await importPrismBuffer(
      appendPzfxTemplate(target, target), 'multi-template-duplicate.pzfx'
    );
    expect(duplicateTemplate.prismGraphBinary).toBeNull();
    expect(duplicateTemplate.prismStyle).toBeUndefined();
    expect(duplicateTemplate.prismMeta.component).toBe('box');
    const duplicatedViews = duplicateTemplate.prismImportViews.filter(view => view.graphId);
    expect(duplicatedViews).toHaveLength(2);
    expect(duplicatedViews.every(view => view.prismMeta?.supported === false
      && /same graph record/i.test(view.prismMeta?.unsupportedReason || ''))).toBe(true);
    expect(duplicateTemplate.prismImportViews.filter(view => !view.graphId)).toEqual([]);
    expect(duplicateTemplate.prismNativeTableViews).toEqual([
      expect.objectContaining({
        sheetId: 'Table0', sourceFormat: 'pzfx', readOnly: true,
        physicalRows: distinctTemplate.importedRows.slice(1)
      })
    ]);

    const noTemplate = await importPrismBuffer(
      removePzfxTemplates(target), 'no-template-column.pzfx'
    );
    expect(noTemplate.prismMeta.component).toBe('box');
    expect(noTemplate.prismMeta.graphType).toBe('');
    expect(noTemplate.prismStyle).toBeUndefined();
  });

  test('imports distinct PZFX graph views over the same source table by graph identity', async () => {
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx');
    const strip = fs.readFileSync(path.join(fixtureDir, 'individual-baseline.pzfx'));
    const bar = fs.readFileSync(path.join(fixtureDir, 'individual-baseline-bar.pzfx'));
    const bytes = appendPzfxTemplate(strip, bar);
    const index = await importPrismBuffer(bytes, 'multi-view-same-table.pzfx', {}, {
      inspectPrismOnly: true
    });
    const graphViews = index.prismImportViews.filter(view => view.graphId);

    expect(graphViews).toHaveLength(2);
    expect(new Set(graphViews.map(view => view.graphId)).size).toBe(2);
    expect(graphViews.every(view => view.prismMeta?.supported !== false)).toBe(true);
    expect(new Set(graphViews.map(view => view.prismMeta.graphType))).toEqual(new Set(['strip', 'bar']));
    for(const view of graphViews){
      const selected = await importPrismBuffer(bytes, 'multi-view-same-table.pzfx', {}, {
        prismTableId: view.tableId, prismGraphId: view.graphId,
        suppressPrismBatch: true
      });
      expect(selected.prismGraphAssociation).toMatchObject({ status: 'matched', graphSheetId: view.graphId });
      expect(selected.prismMeta.graphType).toBe(view.prismMeta.graphType);
    }
  });

  test('imports reordered PZFX graph subsets with matching data and styles', async () => {
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx');
    const source = fs.readFileSync(path.join(fixtureDir, 'individual-baseline.pzfx'));
    const baseline = await importPrismBuffer(source, 'baseline-subset-datasets.pzfx', {}, {

    });
    const subset = await rewritePzfxTemplate(source, binary => {
      const vector = require('../../js/shared/prismBinary.js').parseOuter(binary).records
        .find(record => record.type === 0x0016);
      const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
      const count = view.getUint16(vector.start, true);
      expect(count).toBe(3);
      const first = view.getUint32(vector.start + 2, true);
      const lastOffset = vector.start + 2 + (count - 1) * 12;
      const last = view.getUint32(lastOffset, true);
      view.setUint32(vector.start + 2, last, true);
      view.setUint32(vector.start + 2 + 12, 0xFFFFFFFF, true);
      view.setUint32(lastOffset, first, true);
    });
    const result = await importPrismBuffer(subset, 'subset-datasets.pzfx', {}, {

    });

    expect(result.prismGraphAssociation.status).toBe('matched');
    expect(result.prismGraphBinary).not.toBeNull();
    expect(result.prismStyle.seriesStyles).toHaveLength(2);
    expect(result.importedRows[0]).toHaveLength(2);
    expect(result.prismImportViews).toEqual(expect.arrayContaining([
      expect.objectContaining({
        graphId: expect.any(String),
        viewDataSetIds: expect.arrayContaining([expect.any(String)]),
        prismMeta: expect.objectContaining({ supported: true })
      })
    ]));
    expect(baseline.prismStyle.seriesStyles).toHaveLength(3);
  });

  test.each(['prism', 'pzfx'])('admits raw source observations independently of a rejected %s graph', async extension => {
    const source = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx', `individual-baseline.${extension}`));
    const baseline = await importPrismBuffer(source, `baseline.${extension}`);
    const corrupt = (bytes, outer) => {
      const plot = outer.records.find(record => record.type === 0x8028);
      expect(plot).toBeTruthy();
      new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint16(plot.start + 10, 0xffff, true);
    };
    let changed;
    if(extension === 'pzfx') changed = await rewritePzfxTemplate(source, corrupt);
    else {
      const zip = await window.JSZip.loadAsync(source);
      const doc = JSON.parse(await zip.file('document.json').async('string'));
      const member = `graphs/${doc.sheets.graphs[0]}/data.bin`;
      const bytes = await zip.file(member).async('uint8array');
      corrupt(bytes, window.Shared.prismBinary.parseOuter(bytes));
      zip.file(member, bytes);
      changed = await zip.generateAsync({type:'nodebuffer'});
    }
    const inspected = await importPrismBuffer(changed, `rejected.${extension}`, {}, {inspectPrismOnly:true});
    const nativeGraph = inspected.prismImportViews.find(view => view.graphId);
    expect(nativeGraph.prismMeta.supported).toBe(false);
    const planned = inspected.prismWorkspaceImport.views;
    expect(planned.filter(view => view.graphId)).toEqual([nativeGraph]);
    const sources = planned.filter(view => !view.graphId);
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({ tableId:nativeGraph.tableId, graphId:'',
      title:expect.stringMatching(/\(data only\)$/), prismMeta:{supported:true,component:'box',nativeGraphImported:false} });
    const actual = await importPrismBuffer(changed, `rejected.${extension}`, {}, {
      prismTableId:sources[0].tableId,prismTableOnly:true,componentKey:'box',suppressPrismBatch:true
    });
    expect(actual.prismGraphId).toBe('');
    expect(actual.prismStyle).toBeUndefined();
    expect(actual.prismSourceBinding).toMatchObject({sourceTableOnly:true,graphId:'',graphDatasetIds:[],graphPlotIds:[]});
    expect(actual.prismSourceTable.data).toEqual(baseline.prismSourceTable.data);
    expect(actual.importedRows).toEqual(baseline.importedRows);
    expect(actual.prismMeta.nativeGraphImported).toBe(false);
    const explicit = await importPrismBuffer(source, `baseline.${extension}`, {}, {
      prismTableId:sources[0].tableId,prismTableOnly:true,componentKey:'box',suppressPrismBatch:true
    });
    expect(explicit.prismGraphId).toBe('');
    expect(explicit.prismSourceBinding).toMatchObject({sourceTableOnly:true,graphId:''});
    expect(explicit.prismSourceTable.data).toEqual(baseline.prismSourceTable.data);
    const rejected = await importPrismBuffer(changed, `rejected.${extension}`, {}, {
      prismTableId:nativeGraph.tableId,prismGraphId:nativeGraph.graphId,componentKey:'box',suppressPrismBatch:true
    });
    expect(rejected).toBeNull();
  });

  test.each(['prism','pzfx'])('recognizes the legacy horizontal grouped entered-value Bar drawing profile in %s', async extension => {
    const name = `grouped-bar-flipped.${extension}`;
    const source = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10', extension === 'prism' ? 'controlled' : 'matched-pzfx', name));
    const baseline = await importPrismBuffer(source,name);
    expect(baseline.prismStyle).toMatchObject({flipAxes:true,groupLayout:'interleaved'});
    const change = async (direction = 0, styleConflict = false) => {
      const mutate = (bytes,outer) => {
        const v = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
        const plots = outer.records.filter(record=>record.type===0x8028);
        expect(plots.length).toBeGreaterThan(1);
        for(const plot of plots){
          expect(v.getUint16(plot.start+10,true)).toBe(0);
          expect(v.getUint16(plot.start+110,true)).toBe(3);
          v.setUint16(plot.start+58,0x840a,true);
          v.setUint16(plot.start+112,0,true);
          v.setUint16(plot.start+8,direction,true);
        }
        if(styleConflict){
          const styles=outer.records.filter(record=>record.type===0x009c&&record.size===313);
          expect(styles.length).toBe(plots.length);
          v.setUint8(styles[1].start+32,0); // contradict the interleaved header
        }
      };
      if(extension==='pzfx')return rewritePzfxTemplate(source,mutate);
      const zip=await window.JSZip.loadAsync(source);
      const document=JSON.parse(await zip.file('document.json').async('string'));
      const member=`graphs/${document.sheets.graphs[0]}/data.bin`;
      const bytes=await zip.file(member).async('uint8array');
      mutate(bytes,window.Shared.prismBinary.parseOuter(bytes));
      zip.file(member,bytes);
      return zip.generateAsync({type:'nodebuffer'});
    };
    const imported=await importPrismBuffer(await change(),name);
    expect(imported.prismMeta).toMatchObject({supported:true,graphType:'bar'});
    expect(imported.prismStyle).toMatchObject({flipAxes:true,groupLayout:'interleaved'});
    expect(imported.importedRows).toEqual(baseline.importedRows);
    expect(imported.prismStyle.seriesStyles.map(style=>style.fillColor)).toEqual(baseline.prismStyle.seriesStyles.map(style=>style.fillColor));
    for(const invalid of [await change(1),await change(0,true)]){
      const inspection=await importPrismBuffer(invalid,name,{}, {inspectPrismOnly:true});
      expect(inspection.prismImportViews.find(view=>view.graphId).prismMeta.supported).toBe(false);
    }
  });

  test('rejects an unknown plot mode while preserving the native graph ID', async () => {
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx');
    const source = fs.readFileSync(path.join(fixtureDir, 'individual-baseline.pzfx'));
    const incomplete = await rewritePzfxTemplate(source, (binary, outer) => {
      const plot = outer.records.find(record => record.type === 0x8028);
      new DataView(binary.buffer, binary.byteOffset, binary.byteLength).setUint16(plot.start + 10, 2, true);
    });
    const result = await importPrismBuffer(incomplete, 'optional-display-record.pzfx', {}, {
      inspectPrismOnly: true
    });
    const graphView = result.prismImportViews.find(view => view.graphId);
    expect(graphView.graphId).toBeTruthy();
    expect(graphView?.prismMeta).toMatchObject({ supported: false });
    expect(graphView.prismMeta.unsupportedReason).toMatch(/no verified source-backed plot records/i);
    expect(result.prismImportViews.filter(view => !view.graphId)).toEqual([]);
    expect(result.prismNativeTableViews).toEqual([
      expect.objectContaining({ sheetId: graphView.tableId, readOnly: true })
    ]);
  });

  test('does not use a unique sheet fallback when graph source references are unresolved', async () => {
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx');
    const source = fs.readFileSync(path.join(fixtureDir, 'individual-baseline.pzfx'));
    const unresolved = await rewritePzfxTemplate(source, (binary, outer) => {
      const vector = outer.records.find(record => record.type === 0x0016);
      new DataView(binary.buffer, binary.byteOffset, binary.byteLength).setUint32(vector.start + 2, 0xDEADBEEF, true);
    }, (doc, graphInfos) => {
      doc.querySelector('Table > Title').textContent = graphInfos[0].sheetName;
    });
    const result = await importPrismBuffer(unresolved, 'unresolved-source-reference.pzfx', {}, {
      inspectPrismOnly: true, suppressPrismBatch: true
    });

    expect(result.prismGraphAssociation.status).toBe('unmatched');
    expect(result.prismGraphBinary).toBeNull();
    expect(result.prismStyle).toBeNull();
  });

  test('uses a unique sheet fallback only when graph source references are absent', async () => {
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx');
    const source = fs.readFileSync(path.join(fixtureDir, 'individual-baseline.pzfx'));
    const absent = await rewritePzfxTemplate(source, (_binary, outer, reader) =>
      reader.serializeOuter({ ...outer, records: outer.records.filter(record => record.type !== 0x0016) }),
    (doc, graphInfos) => {
      doc.querySelector('Table > Title').textContent = graphInfos[0].sheetName;
    });
    const result = await importPrismBuffer(absent, 'absent-source-reference.pzfx', {}, {
      inspectPrismOnly: true, suppressPrismBatch: true
    });

    expect(result.prismGraphAssociation).toMatchObject({ status: 'matched', method: 'unique-sheet-name' });
    expect(result.prismGraphBinary).not.toBeNull();
    expect(result.prismStyle.seriesStyles).toHaveLength(3);
  });

  test('finds the outer XML boundary when a PZFX project is nested in an XSL document', async () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism', 'v1', 'parts_of_whole.pzfx');
    const source = fs.readFileSync(fixturePath, 'utf8');
    const rootStart = source.indexOf('<GraphPadPrismFile');
    const rootCloseStart = source.lastIndexOf('</GraphPadPrismFile>');
    const projectXml = source.slice(rootStart, rootCloseStart + '</GraphPadPrismFile>'.length);
    const wrappedXml = `<?xml version="1.0" encoding="UTF-8"?>\n`
      + `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">`
      + `<xsl:template match="/">${projectXml}</xsl:template></xsl:stylesheet>`;
    const wrapped = Buffer.concat([Buffer.from(wrappedXml), Buffer.from([0x00, 0x50, 0x43, 0x46])]);
    const result = await importPrismBuffer(wrapped, 'stylesheet-wrapped.pzfx', {}, {

    });

    expect(result.prismMeta).toMatchObject({ kind: 'pie', dataFormat: 'y_single' });
    expect(result.importedRows).toEqual([
      ['Category', '# of seeds', 'Expected'],
      ['Round and yellow', '315', ''],
      ['Round and green', '108', ''],
      ['Angular and yellow', '101', ''],
      ['Angular and green', '32', '']
    ]);
  });

  test('opens and preserves source edits for wrapper-root PZFX documents', () => {
    const fixturePath = path.join(__dirname, '..', 'fixtures', 'prism', 'v1', 'parts_of_whole.pzfx');
    const source = fs.readFileSync(fixturePath, 'utf8');
    const rootStart = source.indexOf('<GraphPadPrismFile');
    const rootCloseStart = source.lastIndexOf('</GraphPadPrismFile>');
    const projectXml = source.slice(rootStart, rootCloseStart + '</GraphPadPrismFile>'.length);
    const wrappedXml = `<?xml version="1.0" encoding="UTF-8"?>\n`
      + `<wrapper><payload>${projectXml}</payload></wrapper>`;
    const tail = Uint8Array.from([0x00, 0x50, 0x43, 0x46]);
    const sourceBytes = Buffer.concat([Buffer.from(wrappedXml), Buffer.from(tail)]);
    const transport = require('../../js/shared/pzfxTransport.js');
    const project = transport.open(sourceBytes);
    const tableNode = project.table('Table0');
    const columns = project.sourceColumns(tableNode);
    const cell = columns[0].values[0];
    const original = cell.textContent;
    project.replaceContent(cell, 'changed');
    const output = project.render();
    const outputText = window.Shared.tableImport.extractPzfxXmlAndOpaquePayload(output).xmlText;
    expect(outputText).toContain('<d>changed</d>');
    expect(Array.from(output.slice(-tail.length))).toEqual(Array.from(tail));
    expect(outputText).not.toContain(`<d>${original}</d>`);
  });

  test('rejects binary graph content carrying a PZFX extension', async () => {
    const zip = await global.JSZip.loadAsync(fs.readFileSync(path.join(pairedPnas, 'figure-PNAS.prism')));
    const documentModel = JSON.parse(await zip.file('document.json').async('string'));
    const graphId = documentModel.sheets.graphs[0];
    const binary = await zip.file(`graphs/${graphId}/data.bin`).async('uint8array');
    const onError = jest.fn();
    const result = await importPrismBuffer(binary, 'misnamed.pzfx', {}, {
      onError
    });

    expect(result).toBeNull();
    expect(onError.mock.calls[0][0].message).toBe('This file is not a PZFX XML project.');
  });

  test('maps survival PZFX files into survival grid rows', async () => {
    const result = await importPrismFixture('survival.pzfx');

    expect(result.prismMeta).toMatchObject({
      kind: 'survival',
      dataFormat: 'y_single',
      tableClass: 'PZFXTable',
      groupLabels: ['Control', 'Treatment A', 'Treatment B'],
      xTitle: 'Days'
    });
    expect(result.importedRows.slice(0, 3)).toEqual([
      ['Control', '78', '1', '', '', '', ''],
      ['Control', '34', '1', '', '', '', ''],
      ['Control', '123', '0', '', '', '', '']
    ]);
  });

  test('maps single-value multi-series XY PZFX files into grouped scatter rows', async () => {
    const result = await importPrismFixture('x_y_no_rep.pzfx');

    expect(result.prismMeta).toMatchObject({
      kind: 'scatter',
      component: 'scatter',
      adapter: 'scatter-grouped',
      tableType: 'xy',
      replicatesCount: 1,
      groupLabels: ['Ya', 'Yb', 'Yc'],
      xTitle: 'XX'
    });
    expect(result.importedRows).toEqual([
      ['Labels', 'XX', 'Ya', 'Yb', 'Yc'],
      ['A', '1', '100', '1', '5'],
      ['B', '2', '90', '2', '5'],
      ['C', '3', '80', '3', '5']
    ]);
  });

  test('discovers every demo Prism data sheet, groups raw two-way data, and marks summaries unsupported', async () => {
    const first = await importPrismFixture('demo_dataset.prism');
    const lineTable = first.prismTables.find(table => table.title === 'XY: Entering replicate data');
    const summaryTable = first.prismTables.find(table => table.title === 'XY: Entering mean with error values');
    const groupedTable = first.prismTables.find(table => table.title === 'Grouped: Entering replicate data');
    const survivalTable = first.prismTables.find(table => table.title === 'Survival: Two groups');
    const groupedView = first.prismImportViews.find(view => view.tableId === groupedTable.id);
    const line = await importPrismFixture('demo_dataset.prism', { prismTableId: lineTable.id });
    const grouped = await importPrismFixture('demo_dataset.prism', {
      prismTableId: groupedTable.id, prismGraphId: groupedView.graphId
    });
    const summary = await inspectPrismFixture('demo_dataset.prism', summaryTable.id);
    const survival = await importPrismFixture('demo_dataset.prism', { prismTableId: survivalTable.id });

    expect(first).toMatchObject({
      prismTableTitle: 'Grouped: Entering replicate data',
      prismTableCount: 14,
      prismMeta: { component: 'box', tableFormat: 'grouped', adapter: 'box-grouped' }
    });
    expect(first.prismTables.map(table => [table.title, table.prismMeta?.kind])).toEqual([
      ['XY: Entering replicate data', 'scatter'],
      ['XY: Entering mean with error values', 'unsupported'],
      ['Grouped: Entering replicate data', 'column'],
      ['Data 6', 'scatter'],
      ['Survival: Two groups', 'survival'],
      ['Data - missing columns', 'line'],
      ['Y SEN', 'unsupported'],
      ['Y CVN', 'unsupported'],
      ['Y SD', 'unsupported'],
      ['Y SE', 'unsupported'],
      ['Y CV', 'unsupported'],
      ['Y error', 'unsupported'],
      ['Y high low', 'unsupported'],
      ['Data 6', 'scatter']
    ]);
    expect(first.importedRows.slice(0, 3)).toEqual([
      ['CTRL', '', '', '', '', 'TREAT', '', '', '', ''],
      ['compound1', 'compound2', 'compound3', 'compound4', 'compound5', 'compound1', 'compound2', 'compound3', 'compound4', 'compound5'],
      ['0.7054', '0.6016', '0.5956', '0.6901', '0.602307', '1.3211', '1.137', '1.432', '1.4868', '1.599619']
    ]);
    expect(line).toMatchObject({ prismTableTitle: 'XY: Entering replicate data', prismMeta: { kind: 'scatter', component: 'scatter' } });
    expect(grouped.prismStyle).toMatchObject({ legendVisible: true,
      seriesLegendLabels: [
        { dataSetIndex: 0, label: 'Cysticercus' },
        { dataSetIndex: 1, label: 'ESA' }
      ]
    });
    expect(grouped.prismMeta.prismDatasetPresentation.map(item => [item.dataSetId, item.plotObjectId, item.legendLabel]))
      .toEqual(grouped.prismStyle.seriesStyles.map(item => [item.dataSetId, String(item.plotObjectId), item.legendLabel]));
    expect(grouped.prismStyle.seriesLegendLabels.every(item => item.dataSetIndex >= 0)).toBe(true);
    expect(summary.prismMeta).toMatchObject({
      kind: 'unsupported',
      supported: false,
      tableType: 'xy'
    });
    expect(summary.prismMeta.unsupportedReason).toMatch(/summary rather than raw/i);
    expect(survival).toMatchObject({ prismTableTitle: 'Survival: Two groups', prismMeta: { kind: 'survival', component: 'survival' } });
  });

  test('imports a singleton-condition grouped Prism table as a single Box table', async () => {
    const result = await importPrismBuffer(
      await buildSingletonConditionPrismFixture(),
      'singleton-condition.prism'
    );

    expect(result.prismMeta).toMatchObject({
      component: 'box',
      adapter: 'box-single',
      tableType: 'grouped',
      tableFormat: 'single',
      collapsedSingletonCondition: true,
      conditionLabels: ['compound1'],
      groupLabels: ['CTRL', 'TREAT']
    });
    expect(result.importedRows.slice(0, 4)).toEqual([
      ['CTRL', 'TREAT'],
      ['0.7054', '1.3211'],
      ['0.7299', '1.1908'],
      ['0.8065', '1.2463']
    ]);
  });

  test('hands a multi-table Prism import to the workspace batch orchestrator once', async () => {
    const handler = jest.fn(async () => ({ status: 'completed' }));
    window.Shared.tableImport.setPrismBatchHandler(handler);

    const first = await importPrismFixture('demo_dataset.prism');
    handler.mockClear();
    const batchRoot = await importPrismFixture('demo_dataset.prism', {
      prismTableId: first.prismTables[0].id,
      prismBatchRoot: 'true'
    });
    await importPrismFixture('demo_dataset.prism', { prismTableId: first.prismTables[0].id });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][1]).toBe(batchRoot);
  });

  test('treats a cancelled Prism import batch as a quiet cancellation', async () => {
    const handler = jest.fn(async () => ({ status: 'cancelled' }));
    window.Shared.tableImport.setPrismBatchHandler(handler);
    alertSpy.mockClear();

    const result = await importPrismFixture('demo_dataset.prism', { prismBatchRoot: 'true' });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(result).toBeNull();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  test('routes PZFX XY tables to Scatter when no linked graph record is available', async () => {
    const first = await importPrismFixture('demo_dataset.pzfx');
    const summary = await inspectPrismFixture('demo_dataset.pzfx', 'Table5');
    const survival = await importPrismFixture('demo_dataset.pzfx', { prismTableId: 'Table14' });

    expect(first.prismTables.map(table => [table.title, table.prismMeta?.kind])).toEqual([
      ['XY: Entering replicate data', 'scatter'],
      ['XY: Entering mean with error values', 'unsupported'],
      ['Grouped: Entering replicate data', 'column'],
      ['Data 6', 'scatter'],
      ['Survival: Two groups', 'survival'],
      ['Data - missing columns', 'line'],
      ['Y SEN', 'unsupported'],
      ['Y CVN', 'unsupported'],
      ['Y SD', 'unsupported'],
      ['Y SE', 'unsupported'],
      ['Y CV', 'unsupported'],
      ['Y error', 'unsupported'],
      ['Y high low', 'unsupported'],
      ['Data 6', 'scatter']
    ]);
    expect(first).toMatchObject({
      prismTableId: 'Table7',
      prismTableCount: 14,
      prismMeta: { kind: 'column', component: 'box', tableFormat: 'grouped', adapter: 'box-grouped' }
    });
    expect(first.importedRows.slice(0, 3)).toEqual([
      ['CTRL', '', '', '', '', 'TREAT', '', '', '', ''],
      ['compound1', 'compound2', 'compound3', 'compound4', 'compound5', 'compound1', 'compound2', 'compound3', 'compound4', 'compound5'],
      ['0.7054', '0.6016', '0.5956', '0.6901', '0.602307', '1.3211', '1.137', '1.432', '1.4868', '1.599619']
    ]);
    expect(summary.prismMeta).toMatchObject({ kind: 'unsupported', supported: false, tableType: 'xy' });
    expect(survival).toMatchObject({ prismTableId: 'Table14', prismTableTitle: 'Survival: Two groups', prismMeta: { kind: 'survival', component: 'survival' } });
  });

  test('matches PZFX Line, Pie, and Survival styles to their Prism partners', async () => {
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx');
    const pairs = [
      { name: 'line-graph-mean-reaction-time-line-red', component: 'line' },
      { name: 'pie-chart-import-outer-border-off-20261026', component: 'pie' },
      { name: 'survival-line-1pt-20261026', component: 'survival' }
    ];
    const compareAxes = (left, right) => {
      expect(left.axisRanges).toEqual(right.axisRanges);
      expect(left.axisNumberFormats).toEqual(right.axisNumberFormats);
      expect(left.axisGeometry).toEqual(right.axisGeometry);
      expect(left.axisThickness).toEqual(right.axisThickness);
      expect(left.axisTickLengths).toEqual(right.axisTickLengths);
      expect(left.axisTextStyles).toEqual(right.axisTextStyles);
    };
    const fontReferences = style => [
      ...(style.textObjects || []).flatMap(item => item.resolvedRuns || []),
      ...(style.axisFontReferences || [])
    ].filter(font => font.family);

    for(const pair of pairs){
      const prism = await importPrismBuffer(
        fs.readFileSync(path.join(fixtureDir, `${pair.name}.prism`)), `${pair.name}.prism`
      );
      const pzfx = await importPrismBuffer(
        fs.readFileSync(path.join(fixtureDir, `${pair.name}.pzfx`)), `${pair.name}.pzfx`
      );
      expect(pzfx.prismMeta.component).toBe(pair.component);
      expect(pzfx.prismGraphBinary).not.toBeNull();
      compareAxes(pzfx.prismStyle, prism.prismStyle);
      const pzfxFonts = fontReferences(pzfx.prismStyle);
      const prismFonts = fontReferences(prism.prismStyle);
      expect(pzfxFonts.length).toBeGreaterThan(0);
      expect(prismFonts.length).toBeGreaterThan(0);
      expect(pzfxFonts.every(font => font.fontDirectorySource === 'template-font-directory')).toBe(true);
      expect(prismFonts.every(font => font.fontDirectorySource === 'document-font-table')).toBe(true);
      expect(pzfxFonts.map(font => font.family)).toEqual(prismFonts.map(font => font.family));

      if(pair.component === 'line' || pair.component === 'survival'){
        const lineStyles = style => style.seriesStyles.map(series => ({
          title: series.dataSetTitle,
          color: series.lineColor?.hex,
          width: series.lineThickness?.points
        }));
        expect(lineStyles(pzfx.prismStyle)).toEqual(lineStyles(prism.prismStyle));
      }else{
        expect(pzfx.prismStyle.pieSlices.map(slice => slice.fillColor?.hex))
          .toEqual(prism.prismStyle.pieSlices.map(slice => slice.fillColor?.hex));
        expect(pzfx.prismStyle.pieBorder).toEqual(prism.prismStyle.pieBorder);
        expect(pzfx.prismStyle.pieBorder.outer).toMatchObject({
          enabled: false,
          thickness: expect.objectContaining({ points: 3 })
        });
      }
    }
  });

  test('matches graphs in a multi-table PZFX bundle by unique table and graph titles', async () => {
    const fixtureDir = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx');
    const prismBuffer = fs.readFileSync(path.join(fixtureDir, 'testfile.prism'));
    const pzfxBuffer = fs.readFileSync(path.join(fixtureDir, 'testfile.pzfx'));
    const prismIndex = await importPrismBuffer(prismBuffer, 'testfile.prism');
    const pzfxIndex = await importPrismBuffer(pzfxBuffer, 'testfile.pzfx');
    const prismTitles = prismIndex.prismTables.map(table => table.title);
    expect(pzfxIndex.prismTables.map(table => table.title)).toEqual(prismTitles);

    for(const title of prismTitles){
      const prismTable = prismIndex.prismTables.find(table => table.title === title);
      const pzfxTable = pzfxIndex.prismTables.find(table => table.title === title);
      expect(pzfxTable.prismMeta).toMatchObject({
        component: prismTable.prismMeta.component,
        graphType: 'bar',
        graphTypeSource: 'pcff-record'
      });
      const prism = await importPrismBuffer(prismBuffer, 'testfile.prism', {}, {
        prismTableId: prismTable.id
      });
      const pzfx = await importPrismBuffer(pzfxBuffer, 'testfile.pzfx', {}, {
        prismTableId: pzfxTable.id
      });
      expect(pzfx.prismStyle.title).toBe(prism.prismStyle.title);
      expect(pzfx.importedRows).toEqual(prism.importedRows);
      expect(pzfx.prismStyle.xLabel).toBe(prism.prismStyle.xLabel);
      expect(pzfx.prismStyle.yLabel).toBe(prism.prismStyle.yLabel);
      expect(pzfx.prismStyle.axisRanges).toEqual(prism.prismStyle.axisRanges);
      expect(pzfx.prismStyle.axisGeometry).toEqual(prism.prismStyle.axisGeometry);
      expect(pzfx.prismStyle.axisThickness).toEqual(prism.prismStyle.axisThickness);
      expect(pzfx.prismStyle.axisTickLengths).toEqual(prism.prismStyle.axisTickLengths);
      expect(pzfx.prismStyle.axisTextStyles).toEqual(prism.prismStyle.axisTextStyles);
      expect(pzfx.prismStyle.axisFrameGrid).toEqual(prism.prismStyle.axisFrameGrid);
      expect(pzfx.prismStyle.seriesStyles.map(series => ({
        title: series.dataSetTitle,
        symbolSize: series.symbolSize,
        shape: series.shape,
        symbolColor: series.symbolColor?.hex,
        errorColor: series.errorColor?.hex,
        fillColor: series.fillColor?.hex,
        borderColor: series.borderColor?.hex,
        borderThickness: series.borderThickness?.points,
        lineColor: series.lineColor?.hex,
        lineThickness: series.lineThickness?.points
      }))).toEqual(prism.prismStyle.seriesStyles.map(series => ({
        title: series.dataSetTitle,
        symbolSize: series.symbolSize,
        shape: series.shape,
        symbolColor: series.symbolColor?.hex,
        errorColor: series.errorColor?.hex,
        fillColor: series.fillColor?.hex,
        borderColor: series.borderColor?.hex,
        borderThickness: series.borderThickness?.points,
        lineColor: series.lineColor?.hex,
        lineThickness: series.lineThickness?.points
      })));
    }
  }, 30000);

  test.each([
    ['', 'Y', ''],
    ['<Title></Title>', 'Y', ''],
    ['<Title>Y1</Title>', 'Y1', 'Y1']
  ])('keeps native Y titles separate from display defaults (%s)', async (title, displayed, native) => {
    const xml = `<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="numbers" YFormat="replicates" Replicates="1" TableType="XY">
<Title>XY data</Title>
<XColumn><Title>X</Title><Subcolumn><d>1</d><d>2</d></Subcolumn></XColumn>
<YColumn>${title}<Subcolumn><d>10</d><d>20</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const result = await importPrismBuffer(Buffer.from(xml), 'native-title.pzfx');
    expect(result.importedRows).toEqual([
      ['Labels', 'X', displayed], ['', '1', '10'], ['', '2', '20']
    ]);
    expect(result.prismSourceTable.data[0]).toEqual(['X', native]);
    expect(result.prismSourceTable.sourceColumns[1].datasetUid).toBe('Table0:Y1');
  });

  test.each([
    ['controlled/linear-replicates-individual-1715', 'A5F84B89-A707-4DEA-98DC-822C496E60EF', 'Table0', 2, ['Labels', 'Time', 'Group 1 title', '']],
    ['paired/figure-PNAS', '02D60789-2128-4D31-A9A1-37D4FFD4C564', 'Table4', 1, ['Labels', 'MKI67', 'Y']]
  ])('matches authentic blank XY dataset titles across native transports (%s)', async (stem, modernId, legacyId, replicateCount, expectedHeader) => {
    const root = path.join(__dirname, '../fixtures/prism-binary/v10');
    const modern = await importPrismBuffer(fs.readFileSync(path.join(root, stem + '.prism')),
      stem + '.prism', {}, { prismTableId: modernId });
    const legacy = await importPrismBuffer(fs.readFileSync(path.join(root, stem + '.pzfx')),
      stem + '.pzfx', {}, { prismTableId: legacyId });
    for (const result of [modern, legacy]) {
      const source = result.prismSourceTable;
      expect(source).toBeTruthy();
      const yColumns = source.sourceColumns.map((column, index) => ({ column, index }))
        .filter(({ column }) => column.role === 'y');
      expect(yColumns).toHaveLength(replicateCount);
      expect(new Set(yColumns.map(({ column }) => column.datasetUid)).size).toBe(1);
      expect(yColumns.every(({ index }) => source.data[0][index] === '')).toBe(true);
      expect(result.importedRows[0]).toEqual(expectedHeader);
      if(replicateCount > 1){
        expect(source.projection.cells[0].slice(2)).toEqual([null,null]);
        expect(source.projection.local[0].slice(2)).toEqual(['Group 1 title','']);
      }
    }
    expect(legacy.importedRows).toEqual(modern.importedRows);
  });


  test('qualifies the native replicated legacy OLS mean policy without replacing individual observations',async()=>{
    const file=path.join(__dirname,'../fixtures/prism-binary/v10/controlled/linear-replicates-individual-1715.pzfx');
    const bytes=fs.readFileSync(file);
    const inventory=await importPrismBuffer(bytes,'replicated-ols.pzfx',{}, {inspectPrismOnly:true});
    const graphs=inventory.prismImportViews.filter(view=>view.graphId);
    expect(graphs.length).toBeGreaterThan(0);
    const graph=graphs.find(view=>view.prismMeta?.supported && view.prismMeta?.component==='scatter');
    expect(graph).toBeTruthy();
    const imported=await importPrismBuffer(bytes,'replicated-ols.pzfx',{}, {
      prismTableId:'Table0',prismGraphId:graph.graphId
    });
    expect(imported.prismSourceBinding).toMatchObject({dataFormat:'y_replicates',graphId:graph.graphId});
    expect(imported.importedRows.slice(1,4).map(row=>row.slice(1).map(Number)))
      .toEqual([[1,23,28],[2,35,41],[3,51,61]]);
    const planner=window.Shared.prismAnalyses;
    const plan=planner.planXYOwnerImport(imported,'scatter',imported.importedRows);
    expect(plan.batch).toMatchObject({status:'supported',regression:{observationCount:3,observationUnit:'mean'}});
    expect(plan.recomputeRequested).toBe(true);
    const args={component:'scatter',rows:imported.importedRows,sourceBinding:imported.prismSourceBinding};
    const raw=planner.resolveNativeXYOwnerObservations(plan.bridges[0],args);
    expect(raw.observationGroups[0].observationCount).toBe(6);
    expect(planner.planNativeXYLinearRegression(plan.bridges,{...args,rows:args.rows.slice(0,3)})).toBeNull();
    expect(planner.planNativeXYLinearRegression(plan.bridges,{...args,exclusions:{cells:[{row:1,col:2}]}})).toBeNull();
    const source=await importPrismBuffer(bytes,'replicated-ols.pzfx',{}, {
      prismTableId:'Table0',prismTableOnly:true
    });
    expect(source.prismSourceBinding).toMatchObject({sourceTableOnly:true,graphId:'',datasetIds:['Table0:Y1']});
    expect(source.importedRows[0]).toEqual(['Labels','Time','Group 1 title','']);
  });

  test('preserves PZFX excluded values as Graphitix cell exclusions instead of erasing them', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="numbers" YFormat="replicates" Replicates="1" TableType="XY">
<Title>Excluded XY</Title>
<XColumn><Title>X</Title><Subcolumn><d></d><d>1</d><d>2</d></Subcolumn></XColumn>
<YColumn><Title>Y</Title><Subcolumn><d></d><d>10</d><d Excluded="1">20</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const result = await importPrismBuffer(Buffer.from(xml), 'excluded.pzfx');

    expect(result.importedRows).toEqual([
      ['Labels', 'X', 'Y'],
      ['', '1', '10'],
      ['', '2', '20']
    ]);
    expect(result.prismExclusions).toEqual({
      rows: [],
      cols: [],
      cells: [{ row: 2, col: 2 }]
    });
  });

  test('uses the numeric PZFX X representation for date tables', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="date" YFormat="replicates" Replicates="1" TableType="XY">
<Title>Date XY</Title>
<XColumn><Title>Date</Title><Subcolumn><d>0</d><d>1</d></Subcolumn></XColumn>
<XAdvancedColumn><Title>Date</Title><Subcolumn><d>8-Sep-2008</d><d>9-Sep-2008</d></Subcolumn></XAdvancedColumn>
<YColumn><Title>Y</Title><Subcolumn><d>10</d><d>20</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const result = await importPrismBuffer(Buffer.from(xml), 'date.pzfx');

    expect(result.prismMeta).toMatchObject({ component: 'scatter', dateX: true });
    expect(result.importedRows.slice(0, 3)).toEqual([
      ['Labels', 'Date', 'Y'],
      ['', '0', '10'],
      ['', '1', '20']
    ]);
  });

  test('writes date X edits through a transformed PZFX advanced-X display', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="date" YFormat="replicates" Replicates="1" TableType="XY">
<Title>Date XY</Title>
<XColumn><Title>Date</Title><Subcolumn><d>0</d><d>1</d></Subcolumn></XColumn>
<XAdvancedColumn><Title>Date</Title><Subcolumn><d>8-Sep-2008</d><d>9-Sep-2008</d></Subcolumn></XAdvancedColumn>
<YColumn><Title>Y</Title><Subcolumn><d>10</d><d>20</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const result = await importPrismBuffer(Buffer.from(xml), 'date.pzfx');
    const project = require('../../js/shared/pzfxTransport.js').open(Buffer.from(xml));
    const source = result.prismSourceTable;
    const matrix = source.data.map(row => row.slice());
    const xIndex = source.data[0].indexOf('Date');
    matrix[1][xIndex] = '10';
    const data = result.importedRows.map(row => row.slice());
    data[1][data[0].indexOf('Date')] = '10';
    project.writeTable({ sourceFormat: 'pzfx', tableId: 'Table0', tableType: 'xy', dataFormat: 'y_replicates',
      sourceProjection: source.projection, sourceHeader: source.data[0], sourceRowIds: source.projection.rowPlan.sourceRowIds },
      { linkedSourceData: matrix, payload: { data } });
    const output = new TextDecoder().decode(project.render());
    expect(output).toContain('<XColumn><Title>Date</Title><Subcolumn><d>10</d><d>1</d></Subcolumn></XColumn>');
    expect(output).toContain('<XAdvancedColumn><Title>Date</Title><Subcolumn><d>18-Sep-2008</d><d>9-Sep-2008</d></Subcolumn></XAdvancedColumn>');
  });

  test('writes numeric X edits through a formatted PZFX advanced-X display', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="numbers" YFormat="replicates" Replicates="1" TableType="XY">
<Title>Formatted XY</Title>
<XColumn Width="81" Decimals="3" Subcolumns="1"><Title>X</Title><Subcolumn><d>1.234</d><d>2.345</d></Subcolumn></XColumn>
<XAdvancedColumn Width="81" Decimals="1" Subcolumns="1"><Title>X</Title><Subcolumn><d>1.2</d><d>2.3</d></Subcolumn></XAdvancedColumn>
<YColumn><Title>Y</Title><Subcolumn><d>10</d><d>20</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const result = await importPrismBuffer(Buffer.from(xml), 'formatted-x.pzfx');
    const project = require('../../js/shared/pzfxTransport.js').open(Buffer.from(xml));
    const source = result.prismSourceTable;
    const matrix = source.data.map(row => row.slice());
    const xIndex = source.data[0].indexOf('X');
    matrix[1][xIndex] = '3.456';
    const data = result.importedRows.map(row => row.slice());
    data[1][data[0].indexOf('X')] = '3.456';
    project.writeTable({ sourceFormat: 'pzfx', tableId: 'Table0', tableType: 'xy', dataFormat: 'y_replicates',
      sourceProjection: source.projection, sourceHeader: source.data[0], sourceRowIds: source.projection.rowPlan.sourceRowIds },
      { linkedSourceData: matrix, payload: { data } });
    const output = new TextDecoder().decode(project.render());
    expect(output).toContain('<XColumn Width="81" Decimals="3" Subcolumns="1"><Title>X</Title><Subcolumn><d>3.456</d><d>2.345</d></Subcolumn></XColumn>');
    expect(output).toContain('<XAdvancedColumn Width="81" Decimals="1" Subcolumns="1"><Title>X</Title><Subcolumn><d>3.5</d><d>2.3</d></Subcolumn></XAdvancedColumn>');
  });

  test('maps ordinary PZFX OneWay tables into Box single-table rows', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="none" YFormat="replicates" Replicates="1" TableType="OneWay">
<Title>Column data</Title>
<YColumn><Title>Control</Title><Subcolumn><d>10</d><d>11</d></Subcolumn></YColumn>
<YColumn><Title>Treated</Title><Subcolumn><d>20</d><d>21</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const result = await importPrismBuffer(Buffer.from(xml), 'oneway.pzfx');

    expect(result.prismMeta).toMatchObject({
      kind: 'column',
      component: 'box',
      adapter: 'box-single',
      tableType: 'column',
      tableFormat: 'single'
    });
    expect(result.importedRows).toEqual([
      ['Control', 'Treated'],
      ['10', '20'],
      ['11', '21']
    ]);
  });

  test('maps an explicitly selected PZFX ROC table to the ROC row schema', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="none" YFormat="replicates" Replicates="1" TableType="OneWay">
<Title>ORC6</Title>
<YColumn><Title>alive</Title><Subcolumn><d>1</d><d>2</d></Subcolumn></YColumn>
<YColumn><Title>dead</Title><Subcolumn><d>3</d><d>4</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const result = await importPrismBuffer(Buffer.from(xml), 'roc.pzfx', {}, { componentKey: 'roc' });

    expect(result.prismMeta).toMatchObject({ kind: 'roc', component: 'roc', adapter: 'roc', graphType: 'roc' });
    expect(result.importedRows).toEqual([
      ['Class', 'ORC6'],
      ['alive', '1'],
      ['alive', '2'],
      ['dead', '3'],
      ['dead', '4']
    ]);
  });

  test('imports PZFX Table1024 nodes through the standard table pipeline', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table1024 ID="Table0" XFormat="none" YFormat="replicates" Replicates="1" TableType="OneWay">
<Title>Extended column data</Title>
<YColumn><Title>Control</Title><Subcolumn><d>10</d><d>11</d></Subcolumn></YColumn>
<YColumn><Title>Treated</Title><Subcolumn><d>20</d><d Excluded="1">21</d></Subcolumn></YColumn>
</Table1024>
</GraphPadPrismFile>`;
    const result = await importPrismBuffer(Buffer.from(xml), 'table1024.pzfx');

    expect(result.prismMeta).toMatchObject({
      kind: 'column',
      component: 'box',
      adapter: 'box-single',
      tableType: 'column',
      tableFormat: 'single'
    });
    expect(result.importedRows).toEqual([
      ['Control', 'Treated'],
      ['10', '20'],
      ['11', '21']
    ]);
    expect(result.prismExclusions).toEqual({
      rows: [],
      cols: [],
      cells: [{ row: 2, col: 1 }]
    });
  });

  test('imports a singleton-condition grouped PZFX table as a single Box table', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="none" YFormat="replicates" Replicates="2" TableType="TwoWay">
<Title>Singleton condition</Title>
<RowTitlesColumn><Title>Gene</Title><Subcolumn><d>STAG1</d></Subcolumn></RowTitlesColumn>
<YColumn><Title>Sample A</Title><Subcolumn><d>10</d></Subcolumn><Subcolumn><d>11</d></Subcolumn></YColumn>
<YColumn><Title>Sample B</Title><Subcolumn><d>20</d></Subcolumn><Subcolumn><d Excluded="1">21</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const result = await importPrismBuffer(Buffer.from(xml), 'singleton-condition.pzfx');

    expect(result.prismMeta).toMatchObject({
      component: 'box',
      adapter: 'box-single',
      tableType: 'grouped',
      tableFormat: 'single',
      collapsedSingletonCondition: true,
      conditionLabels: ['STAG1'],
      groupLabels: ['Sample A', 'Sample B']
    });
    expect(result.importedRows).toEqual([
      ['Sample A', 'Sample B'],
      ['10', '20'],
      ['11', '21']
    ]);
    expect(result.prismExclusions).toEqual({
      rows: [],
      cols: [],
      cells: [{ row: 2, col: 1 }]
    });
  });

  test.each([['SDN','sd',true],['SEN','sem',true],['SD','sd',false]])(
    'admits source-qualified PZFX entered-summary graphs (%s) through the common workspace planner', async (nativeFormat,metric,hasN) => {
    require('../../js/shared/summaryData.js');
    const fixture = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/controlled/grouped-individual-2-bar-bidirectional.pzfx'), 'utf8');
    const doc = new DOMParser().parseFromString(fixture, 'application/xml');
    const table = doc.getElementsByTagName('Table')[0];
    table.setAttribute('YFormat',nativeFormat);
    // Controlled transport probe: preserve the genuine graph template and
    // replace only the entered Y values with arithmetic sufficient moments.
    for (const y of table.getElementsByTagName('YColumn')) {
      const columns = [...y.getElementsByTagName('Subcolumn')].map(col => [...col.getElementsByTagName('d')]);
      for(let row=0; row<columns[0].length; row++) {
        const values = columns.map(col=>col[row].textContent).filter(v=>v.trim()).map(Number);
        const mean = values.reduce((a,b)=>a+b,0)/values.length;
        const sd = Math.sqrt(values.reduce((sum,v)=>sum+(v-mean)**2,0)/(values.length-1));
        const error=metric==='sem'?sd/Math.sqrt(values.length):sd;
        const summary = values.length ? [mean,values.length>1?error:'',values.length] : ['','',''];
        columns.forEach((col,i)=>{col[row].textContent=String(summary[i]);});
      }
      if(!hasN)y.getElementsByTagName('Subcolumn')[2].remove();
    }
    const inspect = async () => importPrismBuffer(Buffer.from(new XMLSerializer().serializeToString(doc)), 'summary.pzfx', {}, {
      inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false
    });
    const result = await inspect();
    expect(result.prismMeta.supported).toBe(false); // raw importer remains gated
    const admitted = result.prismWorkspaceImport.views[0];
    expect(admitted.prismMeta).toMatchObject({supported:true,component:'box',adapter:'prism-independent-summary'});
    expect(admitted.summaryPlan.graph.datasetIds).toEqual(['Table0:Y1','Table0:Y2']);
    expect(admitted.summaryPlan.matrix[2][0]).toBe('21');
    expect(Number(admitted.summaryPlan.matrix[3][0])).toBeCloseTo(metric==='sem'?2/Math.sqrt(3):2);
    if(hasN)expect(admitted.summaryPlan.matrix[4][0]).toBe('3');
    expect(admitted.summaryPlan.schema.format).toMatchObject({uncertainty:metric,sampleSize:hasN});
    expect(admitted.summaryPlan.nativeBinding.retentionOnly).toBeUndefined();
    expect(result.prismWorkspaceImport.nativeTableViews).toEqual([]);
    // Duplicate templates cannot authorize a native graph projection. The
    // independently representable typed source remains available as data only.
    const template = doc.getElementsByTagName('Template')[0];
    template.parentNode.appendChild(template.cloneNode(true));
    const ambiguous = await inspect();
    expect(ambiguous.prismImportViews.every(view=>view.prismMeta.supported===false)).toBe(true);
    const graphViews = ambiguous.prismWorkspaceImport.views.filter(view => view.graphId);
    expect(graphViews).toHaveLength(2);
    expect(graphViews.every(view => view.prismMeta.supported === false && !view.summaryPlan)).toBe(true);
    const dataViews = ambiguous.prismWorkspaceImport.views.filter(view => !view.graphId);
    expect(dataViews).toHaveLength(1);
    expect(dataViews[0]).toMatchObject({ title: expect.stringMatching(/\(data only\)$/),
      summaryPlan: { matrix: admitted.summaryPlan.matrix,
        nativeBinding: { sourceTableOnly: true, graphId: '', graphDatasetIds: [], graphPlotIds: [] } } });
    expect(dataViews[0].summaryPlan).not.toHaveProperty('graph');
    expect(dataViews[0].summaryPlan).not.toHaveProperty('nativeGraphBinaryBytes');
  });

  test('projects dataset-owned elapsed durations into ordinary linked XY summary owners without native table write authority', async () => {
    require('../../js/shared/summaryData.js');
    require('../../js/shared/dataPipeline.js');
    const { temporalSummaryFixture } = require('../../test-support/prismTemporalSummaryFixture.js');
    const fixture = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/summary/XY-summary-baseline.prism'));
    for(const unit of ['Days','Hours']){
      const bytes = await temporalSummaryFixture(fixture, unit);
      const result = await importPrismBuffer(bytes, 'temporal-summary.prism', {}, {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
      const plans = result.prismWorkspaceImport.views.filter(view=>view.graphId && view.summaryPlan).map(view=>view.summaryPlan);
      expect(plans.map(plan=>plan.graph.component).sort()).toEqual(['line','scatter']);
      for(const plan of plans){
        expect(plan.matrix.slice(1).map(row=>Number(row[0]))).toEqual([0,6,12,24,48,72]);
        expect(plan.xCoordinate).toMatchObject({sourceUnit:unit,axisDisplay:'numeric',nativeWriteSupported:false});
        expect(plan.nativeBinding.tableRetentionOnly).toBe(true);
        const format = window.Shared.columnFormats.fromPrism(plan.xCoordinate);
        expect(format).toEqual({type:'duration',unit:unit.toLowerCase(),inputUnit:unit.toLowerCase(),axisDisplay:'numeric'});
        expect(window.Shared.columnFormats.project('24:00:00',format)).toBe(unit==='Days'?1:24);
        expect(window.Shared.columnFormats.formatTick(1,format)).toBeNull();
      }
    }
    for(const mutate of [x=>{x.dateTimeConversion.flags.push('UNKNOWN');},x=>{x.replicates[0].valueType='real';},x=>{x.dateTimeConversion.units='Months';}]){
      const bytes=await temporalSummaryFixture(fixture,'Days',mutate);
      const result=await importPrismBuffer(bytes,'unknown-temporal.prism',{}, {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
      expect(result.prismWorkspaceImport.views.every(view=>!view.summaryPlan)).toBe(true);
    }
  });

  const degradationWitness = process.env.GRAPHITIX_PRISM_DEGRADATION_FIXTURE;
  privateWitnessTest(test, 'GRAPHITIX_PRISM_DEGRADATION_FIXTURE', 'file', PRIVATE_WITNESS_REASON)('admits the authentic degradation timeSpan summary graphs', async () => {
    require('../../js/shared/summaryData.js');
    const bytes=fs.readFileSync(degradationWitness);
    const result=await importPrismBuffer(bytes,'Degradation_Analysis.prism',{}, {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
    const admitted=result.prismWorkspaceImport.views.filter(view=>view.graphId && view.prismMeta?.supported===true);
    expect(admitted).toHaveLength(47);
    const views=result.prismWorkspaceImport.views.filter(view=>view.graphId && view.summaryPlan?.xCoordinate);
    const plan=views.find(view=>view.title==='82_MMPVars_Deg')?.summaryPlan;
    expect(plan).toBeDefined();
    expect(plan.graph.component).toBe('line');
    expect(plan.nativeBinding.tableRetentionOnly).toBe(true);
    expect(plan.schema.format).toMatchObject({uncertainty:'sd',sampleSize:true});
    expect(plan.matrix.slice(1).map(row=>Number(row[0]))).toEqual([0,1/6,1,2,3,4]);
    expect(views.map(view=>view.title).sort()).toEqual([
      '4A10K ColDeg 4_4','4A10K ColDeg 4_13','4A10K TrypDeg 4_13','4A10K highMMP TrypDeg 4_13',
      '4A20K-Tryp-Deg 5_10','4A10K-TrypDeg_7_2','4A20K-TrypDeg_7_2','TrypDeg-Legend',
      '42-TrypDeg_NS_UG_11_11','42-TrypDeg_WS_UG_11_11','42-TrypDeg_NS_UG_12_9','42-TrypDeg_WS_UG_12_9',
      'CellGel-Deg','Copy of CellGel-Deg','US-TrypClga-Deg','UM-TrypClga-Deg','UH-TrypClga-Deg','Legend','82_MMPVars_Deg'
    ].sort());
  },30000);

  test('retains the qualified common USER summary attribute without accepting cell-local or unknown status bits', async () => {
    require('../../js/shared/summaryData.js');
    const fixture=fs.readFileSync(path.join(__dirname,'../fixtures/prism-binary/v10/summary/XY-summary-baseline.prism'));
    const probe=async(mode)=>{
      const zip=await window.JSZip.loadAsync(fixture);
      const doc=JSON.parse(await zip.file('document.json').async('string'));
      const sheet=JSON.parse(await zip.file('data/sheets/'+doc.sheets.data[0]+'/sheet.json').async('string'));
      const member='data/sets/'+sheet.table.dataSets[0]+'.json';
      const dataset=JSON.parse(await zip.file(member).async('string'));
      const rep=dataset.replicates[0];
      if(mode==='common') rep.commonAttributes.push('USER');
      if(mode==='cell') rep.cellAttributes=[{rows:'0',attributes:['USER']}];
      if(mode==='unknown') rep.commonAttributes.push('USER','CENSORED');
      zip.file(member,JSON.stringify(dataset));
      return importPrismBuffer(await zip.generateAsync({type:'uint8array'}),'summary-user-flag.prism',{},
        {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
    };
    const result=await probe('common');
    const plans=result.prismWorkspaceImport.views.filter(view=>view.graphId && view.summaryPlan).map(view=>view.summaryPlan);
    expect(plans).toHaveLength(2);
    for(const plan of plans){
      expect(plan.nativeBinding.tableRetentionOnly).toBe(true);
      expect(plan.sourceTable.sourceCells[1].some(cell=>cell?.flags.includes('USER'))).toBe(true);
      expect(plan.exclusions.cells).toEqual([]);
    }
    for(const mode of ['cell','unknown']){
      const rejected=await probe(mode);
      expect(rejected.prismWorkspaceImport.views.every(view=>!view.summaryPlan)).toBe(true);
    }
  });

  test('admits only the independently verified legacy numeric X common-mask profile', async () => {
    require('../../js/shared/summaryData.js');
    const fixture = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/summary/XY-summary-baseline.prism'));
    const mask = ['NUMERIC','NOTCONV','CENSORED','NOACTUAL','OUTLIER','USER','SECTION_TITLE','ERRONEOUS_VALUE','BAD_VALUE'];
    const probe = async (mutate = () => {}) => {
      const zip = await window.JSZip.loadAsync(fixture);
      const document = JSON.parse(await zip.file('document.json').async('string'));
      const sheet = JSON.parse(await zip.file('data/sheets/'+document.sheets.data[0]+'/sheet.json').async('string'));
      const table = sheet.table;
      const member = 'data/sets/'+table.xDataSet+'.json';
      const x = JSON.parse(await zip.file(member).async('string'));
      const replicate = x.replicates[0];
      replicate.commonAttributes = mask.slice();
      replicate.significantDigitsCount = 15;
      replicate.cellAttributes = [{rows:'0',attributes:['SCI_NOTATION']}];
      const csvMember = 'data/tables/'+table.uid+'/data.csv';
      const csv = (await zip.file(csvMember).async('string')).replace(/^0,/, '1e-9,');
      mutate(replicate, document);
      zip.file(member, JSON.stringify(x));
      zip.file(csvMember, csv);
      zip.file('document.json', JSON.stringify(document));
      return importPrismBuffer(await zip.generateAsync({type:'uint8array'}), 'legacy-common-mask.prism', {},
        {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
    };
    const result = await probe();
    const admitted = result.prismWorkspaceImport.views.filter(view => view.summaryPlan);
    expect(admitted.length).toBeGreaterThan(0);
    const plan = admitted[0].summaryPlan;
    expect(plan.matrix.slice(1).map(row=>Number(row[0]))).toEqual([1e-9,6,12,24,48,72]);
    expect(plan.exclusions.cells).toEqual([]);
    expect(plan.nativeBinding.tableRetentionOnly).toBe(true);
    expect(plan.nativeBinding.retentionOnly).toBeUndefined();
    expect(plan.sourceTable.sourceCells[1][0].flags).toEqual([...mask,'SCI_NOTATION']);
    expect(plan.sourceTable.sourceColumns[0].provenance.commonFlags).toEqual(mask);
    for(const mutate of [
      rep=>{rep.commonAttributes.pop();},
      rep=>{rep.cellAttributes.push({rows:'1',attributes:['BAD_VALUE']});},
      rep=>{rep.cellAttributes.push({rows:'1',attributes:['CENSORED']});},
      rep=>{rep.cellAttributes.push({rows:'1',attributes:['EXCLUDED']});},
      (_rep,doc)=>{doc.createdBy.version='10.2.0';}
    ]){
      const rejected = await probe(mutate);
      expect(rejected.prismWorkspaceImport.views.every(view=>!view.summaryPlan)).toBe(true);
    }
  });

  test('qualifies only the witnessed immutable unlabelled summary X formatting for a source-only owner', async () => {
    require('../../js/shared/summaryData.js');
    const fixture = fs.readFileSync(path.join(__dirname, '../fixtures/prism-binary/v10/summary/XY-summary-baseline.prism'));
    const probe = async (mutate = () => {}, graphless = true) => {
      const zip = await window.JSZip.loadAsync(fixture);
      const document = JSON.parse(await zip.file('document.json').async('string'));
      const sheet = JSON.parse(await zip.file('data/sheets/'+document.sheets.data[0]+'/sheet.json').async('string'));
      const table = sheet.table;
      const member = 'data/sets/'+table.xDataSet+'.json';
      const dataset = JSON.parse(await zip.file(member).async('string'));
      const replicate = dataset.replicates[0];
      replicate.cellAttributes = [{rows:String(replicate.lastRow),attributes:['SCI_NOTATION']}];
      const csvMember = 'data/tables/'+table.uid+'/data.csv';
      zip.file(csvMember, (await zip.file(csvMember).async('string')).replace(/^0,/, '1e-9,'));
      if (graphless) document.sheets.graphs = [];
      mutate(replicate, document);
      zip.file(member, JSON.stringify(dataset));
      zip.file('document.json', JSON.stringify(document));
      const result = await importPrismBuffer(await zip.generateAsync({type:'uint8array'}), 'immutable-formatted-x.prism', {},
        {inspectPrismOnly:true,suppressPrismBatch:true,renameTab:false});
      return result.prismWorkspaceImport.views.filter(view=>view.summaryPlan);
    };
    const source = (await probe()).find(view=>!view.graphId);
    expect(source.summaryPlan.nativeBinding).toMatchObject({sourceTableOnly:true,rowTitlesDatasetId:''});
    expect(source.summaryPlan.sourceTable.sourceColumns[0].provenance.fixedXFormatting).toBe(true);
    expect(source.summaryPlan.matrix.slice(1).map(row=>Number(row[0]))).toEqual([1e-9,6,12,24,48,72]);
    const graphs = (await probe(undefined, false)).filter(view=>view.graphId);
    expect(graphs.length).toBeGreaterThan(0);
    expect(graphs.every(view=>view.summaryPlan.nativeBinding.tableRetentionOnly===true)).toBe(true);
    for(const mutate of [
      rep=>{rep.cellAttributes[0].rows='0';},
      rep=>{rep.cellAttributes[0].attributes.push('NOAUTODEC');},
      rep=>{rep.cellAttributes.push({rows:'1',attributes:['EXCLUDED']});},
      rep=>{rep.significantDigitsCount=15;},
      (_rep,doc)=>{doc.createdBy.version=doc.modifiedBy.version='10.2.0';}
    ]) {
      const views = await probe(mutate);
      expect(views.some(view=>view.summaryPlan.nativeBinding.sourceTableOnly===true)).toBe(false);
    }
  });

  test('marks precomputed PZFX summaries and unsupported table organizations as non-importable', async () => {
    const summaryXml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="numbers" YFormat="SDN" TableType="XY">
<Title>Summary</Title>
<XColumn><Title>X</Title><Subcolumn><d>1</d></Subcolumn></XColumn>
<YColumn><Title>Y</Title><Subcolumn><d>10</d></Subcolumn><Subcolumn><d>2</d></Subcolumn><Subcolumn><d>4</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const contingencyXml = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="none" YFormat="single" TableType="Contingency">
<Title>Counts</Title>
<YColumn><Title>A</Title><Subcolumn><d>10</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;
    const summary = await importPrismBuffer(Buffer.from(summaryXml), 'summary.pzfx', {}, {
      inspectPrismOnly: true
    });
    const contingency = await importPrismBuffer(Buffer.from(contingencyXml), 'contingency.pzfx', {}, {
      inspectPrismOnly: true
    });

    expect(summary.prismMeta).toMatchObject({ kind: 'unsupported', supported: false, tableType: 'xy' });
    expect(summary.prismMeta.unsupportedReason).toMatch(/summary rather than raw/i);
    expect(contingency.prismMeta).toMatchObject({ kind: 'unsupported', supported: false, tableType: 'contingency' });
    expect(contingency.prismMeta.unsupportedReason).toMatch(/contingency/i);
  });

  test('does not show Prism limitation warning for regular text imports', async () => {
    const file = new window.File(['A,B\n1,2\n'], 'regular.csv', { type: 'text/csv' });
    const input = document.createElement('input');
    input.type = 'file';
    Object.defineProperty(input, 'files', {
      value: [file],
      configurable: true
    });

    const result = await window.Shared.tableImport.openFile(input, {
      onRows: rows => ({ importedRows: rows })
    });

    expect(alertSpy).not.toHaveBeenCalled();
    expect(result.importedRows).toEqual([
      ['A', 'B'],
      ['1', '2']
    ]);
  });

  test('renames the active tab to the imported file name without extension', async () => {
    const activeTab = { id: 'tab-1', title: 'Histogram', type: 'hist' };
    window.Main = global.Main = {
      session: {
        getActiveTab: jest.fn(() => activeTab)
      },
      tabs: {
        commitTabRename: jest.fn((tabId, title) => {
          activeTab.title = title;
        })
      }
    };
    const file = new window.File(['A,B\n1,2\n'], 'Dose response.csv', { type: 'text/csv' });
    const input = document.createElement('input');
    input.type = 'file';
    Object.defineProperty(input, 'files', {
      value: [file],
      configurable: true
    });

    await window.Shared.tableImport.openFile(input, {
      onRows: rows => ({ importedRows: rows })
    });

    expect(window.Main.tabs.commitTabRename).toHaveBeenCalledWith(
      'tab-1',
      'Dose response',
      { reason: 'table-import-file-name' }
    );
    expect(activeTab.title).toBe('Dose response');
  });
});
