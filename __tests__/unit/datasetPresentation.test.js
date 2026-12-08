'use strict';

const presentation = require('../../js/shared/datasetPresentation.js');

describe('shared dataset presentation contract', () => {
  test.each(['line','scatter'])('ordinary %s raw settings use the shared immutable planner',component=>{
    const prior={uncertaintyDisplay:'bars',uncertaintyMetric:'sem',prismDatasetPresentation:null};
    const hidden=presentation.planXYUncertaintySettings(prior,{uncertaintyDisplay:'none'},component);
    expect(hidden.uncertaintyMetric).toBe('sem');
    const shown=presentation.planXYUncertaintySettings(hidden,{uncertaintyDisplay:'bars'},component);
    expect(shown.uncertaintyMetric).toBe('sem');
    expect(prior.uncertaintyDisplay).toBe('bars');
  });

  test.each(['line','scatter'])('%s mixed uncertainty survives hide, serialization and show', component => {
    const records = presentation.normalize([
      {sourceId:'a',plotObjectId:'1',xyPresentation:'mean-sd',uncertaintyVisible:true},
      {sourceId:'b',plotObjectId:'2',xyPresentation:'mean-sem',uncertaintyVisible:true}
    ]);
    const prior = {uncertaintyDisplay:'bars',uncertaintyMetric:'mixed',prismDatasetPresentation:records};
    const hidden = presentation.planXYUncertaintySettings(prior,{uncertaintyDisplay:'none'},component);
    expect(hidden.uncertaintyMetric).toBe('mixed');
    expect(hidden.prismDatasetPresentation).toEqual(records.map(record=>({...record,uncertaintyVisible:false})));
    const reopened = JSON.parse(JSON.stringify(hidden));
    expect(presentation.xyUncertaintyFromRecords(reopened,component)).toEqual({uncertaintyDisplay:'none',uncertaintyMetric:'mixed'});
    expect(presentation.normalizeXYUncertaintySettings(reopened,component)).toEqual({uncertaintyDisplay:'none',uncertaintyMetric:'mixed'});
    const restored = presentation.planXYUncertaintySettings(reopened,{uncertaintyDisplay:'bars'},component);
    expect(restored.prismDatasetPresentation).toEqual(records);
    expect(restored.uncertaintyMetric).toBe('mixed');
    expect(prior.prismDatasetPresentation).toEqual(records);
  });

  test('Scatter CI uses bars and Line legacy CI uses bands without changing its metric',()=>{
    const config={prismXYPresentation:['mean-ci']};
    expect(presentation.xyUncertaintyFromRecords(config,'scatter')).toEqual({uncertaintyDisplay:'bars',uncertaintyMetric:'ci'});
    expect(presentation.xyUncertaintyFromRecords(config,'line')).toEqual({uncertaintyDisplay:'band',uncertaintyMetric:'ci'});
  });

  test('independent Line uncertainty geometry survives metric edits and legacy migration',()=>{
    const records=presentation.normalize([
      {sourceId:'a',plotObjectId:'p-a',xyPresentation:'mean-ci',uncertaintyVisible:true},
      {sourceId:'b',plotObjectId:'p-b',xyPresentation:'mean-sd',uncertaintyVisible:true},
      {sourceId:'c',plotObjectId:'p-c',xyPresentation:'individual'},
      {sourceId:'d',plotObjectId:'p-d',xyPresentation:'mean-sem',uncertaintyVisible:false}
    ]);
    const previous={...presentation.xyUncertaintyFromRecords({prismDatasetPresentation:records},'line'),
      prismDatasetPresentation:records};
    expect(previous.uncertaintyDisplay).toBe('mixed');
    const next=presentation.planXYUncertaintySettings(previous,{uncertaintyMetric:'sem'},'line');
    const restored=presentation.normalize(JSON.parse(JSON.stringify(next.prismDatasetPresentation)));
    expect(restored.map(record=>[record.sourceId,record.xyPresentation,presentation.xyUncertaintyDisplayForRecord(record,'line')]))
      .toEqual([['a','mean-sem','band'],['b','mean-sem','bars'],['c','individual','individual'],['d','mean-sem','none']]);
    expect(next.uncertaintyMetric).toBe('sem');
    expect(next.uncertaintyDisplay).toBe('mixed');
    expect(restored[2]).toEqual(records[2]);
    expect(restored[3]).toEqual(records[3]);
    const ci=presentation.planXYUncertaintySettings(next,{uncertaintyMetric:'ci'},'line');
    expect(ci.prismDatasetPresentation.map(record=>presentation.xyUncertaintyDisplayForRecord(record,'line')))
      .toEqual(['band','bars','individual','none']);
    expect(ci.prismDatasetPresentation[1].uncertaintyGeometry).toBe('bars');
    expect(presentation.xyUncertaintyFromRecords(ci,'line')).toEqual({uncertaintyDisplay:'mixed',uncertaintyMetric:'ci'});
    expect(previous.prismDatasetPresentation).toEqual(records);
  });

  test('Scatter mixed display metric changes preserve individual and hidden source series',()=>{
    const records=presentation.normalize([
      {sourceId:'a',xyPresentation:'mean-sd',uncertaintyVisible:true},
      {sourceId:'b',xyPresentation:'individual'},
      {sourceId:'c',xyPresentation:'mean-sem',uncertaintyVisible:false}
    ]);
    const previous={...presentation.xyUncertaintyFromRecords({prismDatasetPresentation:records},'scatter'),
      prismDatasetPresentation:records};
    const next=presentation.planXYUncertaintySettings(previous,{uncertaintyMetric:'ci'},'scatter');
    expect(next.prismDatasetPresentation.map(record=>[record.xyPresentation,presentation.xyUncertaintyDisplayForRecord(record,'scatter')]))
      .toEqual([['mean-ci','bars'],['individual','individual'],['mean-sem','none']]);
    expect(next.uncertaintyDisplay).toBe('mixed');
    expect(next.uncertaintyMetric).toBe('ci');
    expect(next.prismDatasetPresentation[1]).toEqual(records[1]);
    expect(next.prismDatasetPresentation[2]).toEqual(records[2]);
  });

  test('fit visibility is default-on, exact-keyed, immutable and archive-compatible', () => {
    const original = {'group:0':{fill:'#123456'},'group:1':{fill:'#654321'}};
    const hidden = presentation.withFitCurveVisibility(original,'group:0',false);
    expect(presentation.isFitCurveVisible(original,'group:0')).toBe(true);
    expect(presentation.isFitCurveVisible(hidden,'group:0')).toBe(false);
    expect(presentation.isFitCurveVisible(hidden,'group:1')).toBe(true);
    expect(hidden['group:0']).toEqual({fill:'#123456',fitCurveVisible:false});
    expect(original['group:0']).toEqual({fill:'#123456'});
    const restored = JSON.parse(JSON.stringify(hidden));
    expect(presentation.isFitCurveVisible(restored,'group:0')).toBe(false);
    expect(presentation.withFitCurveVisibility(restored,'group:0',true)).toEqual(original);
    const empty = presentation.withFitCurveVisibility({},'group:0',false);
    expect(presentation.withFitCurveVisibility(empty,'group:0',true)).toEqual({});
    expect(() => presentation.withFitCurveVisibility({},'',false)).toThrow(TypeError);
    const special = presentation.withFitCurveVisibility({},'__proto__',false);
    expect(Object.getPrototypeOf(special)).toBe(Object.prototype);
    expect(presentation.isFitCurveVisible(special,'__proto__')).toBe(false);
  });


  test('migrates legacy Line label-keyed presentation to physical slots without changing the source', () => {
    const config = { labelColors: { A: '#ff0000', B: '#0000ff' },
      seriesStyles: { A: { shape: 'square' }, B: { shape: 'circle' } },
      overlayStyles: { global: { width: 2 }, bySeries: { A: { visible: true }, B: { visible: false } } } };
    const before = JSON.parse(JSON.stringify(config));
    const migrated = presentation.migrateLineGroupStyles(config, ['B', 'A', 'A']);
    expect(migrated.linePresentationIdentity).toBe(1);
    expect(migrated.labelColors).toEqual({'group:0':'#0000ff','group:1':'#ff0000','group:2':'#ff0000'});
    expect(migrated.seriesStyles).toEqual({'group:0':{shape:'circle'},'group:1':{shape:'square'},'group:2':{shape:'square'}});
    expect(migrated.overlayStyles).toEqual({global:{width:2},bySeries:{'group:0':{visible:false},'group:1':{visible:true},'group:2':{visible:true}}});
    expect(config).toEqual(before);
    const reopened = JSON.parse(JSON.stringify(migrated));
    expect(presentation.migrateLineGroupStyles(reopened, ['Renamed', 'Renamed', 'A'])).toBe(reopened);
    const native = {...config, prismDatasetIds:['native-id']};
    expect(presentation.migrateLineGroupStyles(native, ['A'])).toBe(native);
  });

  test('keeps native legend labels with the owner plot identity across normalization and reopen', () => {
    const records = presentation.normalize([
      { plotObjectId: 17, sourceId: 'source-a', legendLabel: 'Treatment A' }
    ]);
    expect(JSON.parse(JSON.stringify(records))).toEqual([
      expect.objectContaining({ plotObjectId: '17', sourceId: 'source-a',
        legendLabel: 'Treatment A' })
    ]);
  });

  test('projects observation styles by plot and stable source row, across reorder and reopen', () => {
    const records = presentation.normalize([
      { plotObjectId: 7, sourceId: 'repeated', observations: [
        { sourceRowId: 4, markerRGBA: [251, 1, 6, 255],
          label: { visible: true, relX: 0.25, relY: 0.5, fontSizePt: 19 } }
      ] },
      { plotObjectId: 8, sourceId: 'repeated', observations: [
        { sourceRowId: 4, markerRGBA: [0, 0, 255, 255] }
      ] }
    ]);
    const reopened = JSON.parse(JSON.stringify(records));
    const resolve = presentation.createObservationResolver(reopened,
      { rowPlan: { headerRows: 1, keys: ['0:9', '0:4', '0:12'] } });
    expect(resolve({ rowIndex: 2, plotObjectId: 7, label: 'duplicate' }).markerRGBA).toEqual([251, 1, 6, 255]);
    expect(resolve({ rowIndex: 2, plotObjectId: 8, label: 'duplicate' }).markerRGBA).toEqual([0, 0, 255, 255]);
    expect(resolve({ rowIndex: 1, plotObjectId: 7 })).toBeNull();
    expect(resolve({ rowIndex: 2, plotObjectId: 99 })).toBeNull();
    expect(presentation.createObservationResolver(records, null)({ rowIndex: 4, plotObjectId: 7 })).toBeNull();
    expect(presentation.createObservationResolver(records, { width: 3, sourceRowIds: [0, 12, 4],
      cells: [[], [3, 4, 5], [6, 7, 8]] })({ rowIndex: 2, plotObjectId: 7 }).markerRGBA).toEqual([251, 1, 6, 255]);
    expect(presentation.projectLabelPosition(resolve({ rowIndex: 2, plotObjectId: 7 }).label,
      { left: 100, top: 40, width: 400, height: 200 })).toEqual({ x: 200, y: 140, anchor: 'start' });
    expect(presentation.projectLabelPosition({ offset: { relX: 0.02, relY: -0.1 } },
      { left: 100, top: 40, width: 400, height: 200 }, { x: 230, y: 120 }))
      .toEqual({ x: 238, y: 100, anchor: 'start' });
    reopened[0].observations[0].markerRGBA[0] = 0;
    expect(records[0].observations[0].markerRGBA[0]).toBe(251);
  });

  test('projects mixed axis origins without freezing automatic minima', () => {
    const shared = require('../../js/shared/prismSemanticProjection.js');
    const style = { origins: { x: 'zero', primaryY: 'minimum' }, scales: {} };
    expect(shared.projectXYOriginControls(style)).toEqual({ originMode: 'custom',
      originX: '0', originY: '', includeZeroX: false, includeZeroY: false });
    const settings = shared.projectXYAxisSettings({ component: 'scatter',
      currentSettings: { x: {}, y: {} }, axisStyle: { ...style, ranges: { y: { min: -2, max: 3 } } },
      normalizeLogBase: value => value || 10, normalizeAutoRangeHint: value => value || null });
    expect(settings.y.additionalTicks).toEqual([expect.objectContaining({ value: 0,
      showTick: false, showLine: true, source: 'native-auto-zero', linePattern: 'dotted' })]);
    expect(shared.resolveXYReferenceTicks(settings.y.additionalTicks,
      { min: -2, max: 3, originMode: 'lower' })).toHaveLength(1);
    expect(shared.resolveXYReferenceTicks(settings.y.additionalTicks,
      { min: 1, max: 3, originMode: 'lower' })).toHaveLength(0);
    expect(shared.resolveXYReferenceTicks(settings.y.additionalTicks,
      { min: -2, max: 3, originMode: 'zero' })).toHaveLength(0);
  });

  test('decodes bounded native observation records without mistaking label sequence for row identity', async () => {
    const { buffer, plotObjectId } = await require('../../test-support/prismObservationFixture').makeObservationFixture();
    const zip = await require('../../libs/jszip.min').loadAsync(buffer);
    const member = Object.keys(zip.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
    const binary = require('../../js/shared/prismBinary');
    const outer = binary.parseOuter(await zip.file(member).async('uint8array'));
    const decoded = binary.extractObservationPresentation(outer).find(item => item.plotObjectId === plotObjectId);
    expect(decoded.observations.slice(0, 2)).toEqual([
      expect.objectContaining({ sourceRowId: 1, markerRGBA: [251, 1, 6, 255],
        label: expect.objectContaining({ visible: true, fontSizePt: 12 }) }),
      expect.objectContaining({ sourceRowId: 2, markerRGBA: [0, 0, 255, 255] })
    ]);
    const marker = outer.records.find(item => item.type === 0x00AE && item.size === 510);
    new DataView(outer.bytes.buffer, outer.bytes.byteOffset).setUint32(marker.start + 4, 3, true);
    expect(binary.extractObservationPresentation(outer).find(item => item.plotObjectId === plotObjectId)
      .observations.every(item => !item.markerRGBA)).toBe(true);
  });

  test('does not enable row labels on an unlabeled native graph', async () => {
    const bytes = await require('node:fs/promises').readFile(require('node:path').join(__dirname,
      '../fixtures/prism-binary/v10/controlled/scatter-graph.prism'));
    const zip = await require('../../libs/jszip.min').loadAsync(bytes);
    const member = Object.keys(zip.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
    const binary = require('../../js/shared/prismBinary');
    expect(binary.extractObservationPresentation(binary.parseOuter(await zip.file(member).async('uint8array')))
      .every(record => record.observations.every(item => !item.label?.visible))).toBe(true);
  });

  test('requires plot activation and honors per-row label overrides even with cached rectangles', async () => {
    const binary = require('../../js/shared/prismBinary');
    for(const [mode, expected] of [['none', []], ['one', [2]], ['all', [1,2,3,4,5,6,7,8,9,10]]]){
      const { buffer } = await require('../../test-support/prismObservationFixture').makeObservationFixture({ labels: mode });
      const zip = await require('../../libs/jszip.min').loadAsync(buffer);
      const member = Object.keys(zip.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
      const bytes = await zip.file(member).async('uint8array');
      const outer = binary.parseOuter(bytes);
      const visible = () => binary.extractObservationPresentation(outer).flatMap(record => record.observations)
        .filter(item => item.label?.visible).map(item => item.sourceRowId).sort((a,b) => a-b);
      expect(visible()).toEqual(expected);
      const plot = outer.records.find(record => record.type === 0x8028
        && bytes[record.start] === binary.extractObservationPresentation(outer)[0].plotObjectId);
      bytes[plot.start + 113] &= 0x7f;
      expect(visible()).toEqual([]);
    }
  });

  test('uses live source row titles and never replaces an empty native label with a series name', () => {
    const records = [{ plotObjectId: 1, observations: [4, 9].map(sourceRowId => ({
      sourceRowId, label: { visible: true, textSource: 'row-title', sourceColumn: 0 }
    })) }];
    const projection = { rowPlan: { headerRows: 1, keys: ['0:4', '0:9'] } };
    const sourceRecord = { rowIds: [0, 4, 9], cells: [['Sample'], ['duplicate'], ['']] };
    const resolve = presentation.createObservationResolver(records, projection, { sourceRecord });
    expect(resolve({ plotObjectId: 1, rowIndex: 1 }).label).toMatchObject({ visible: true, text: 'duplicate' });
    expect(resolve({ plotObjectId: 1, rowIndex: 2 }).label).toMatchObject({ visible: false, text: '' });
    expect(presentation.createObservationResolver(records, projection)({ plotObjectId: 1, rowIndex: 1 })
      .label.visible).toBe(false);
    const edited = { ...sourceRecord, cells: [['Sample'], ['renamed'], ['']] };
    const resolveEdited = presentation.createObservationResolver(records, projection, { sourceRecord: edited });
    expect(resolveEdited({ plotObjectId: 1, rowIndex: 1 }).label.text).toBe('renamed');
  });
  test('normalizes stable source identity without turning unknown into hidden', () => {
    const records = presentation.normalize([
      { dataSetId: 'y-2', connectLines: false },
      { dataSetId: 'y-1', xyPresentation: 'MEAN-CI', uncertaintyVisible: true }
    ], { role: 'dataset-series', family: 'xy' });

    expect(records).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'dataset-series:y-2',
        sourceId: 'y-2',
        role: 'dataset-series',
        connectLines: false,
        xyPresentation: null,
        uncertaintyVisible: null
      }),
      expect.objectContaining({
        id: 'dataset-series:y-1',
        sourceId: 'y-1',
        xyPresentation: 'mean-ci',
        uncertaintyVisible: true
      })
    ]));
  });

  test('resolves by source identity before positional fallback', () => {
    const records = presentation.normalize([
      { dataSetId: 'first', connectLines: true },
      { dataSetId: 'second', connectLines: false }
    ]);

    expect(presentation.resolve(records, { sourceId: 'second', index: 0 }).connectLines).toBe(false);
    expect(presentation.resolve(records, { index: 0 }).sourceId).toBe('first');
  });

  test('never substitutes an unrelated record for a missing or conflicting explicit identity', () => {
    const records = presentation.normalize([
      { plotObjectId: 7, sourceId: 'A', connectLines: true },
      { plotObjectId: 8, sourceId: 'B', connectLines: false },
      { plotObjectId: 9, sourceId: 'A', connectLines: false }
    ]);
    for(const target of [{ sourceId: 'missing', index: 0 }, { plotObjectId: 99, index: 0 },
      { plotObjectId: 7, sourceId: 'B', index: 1 }, { sourceId: 'A' },
      { sourceId: 'A', index: 1 }, { id: 'missing', index: 0 }]){
      expect(presentation.resolve(records, target)).toBeNull();
      expect(presentation.patch(records, target, { connectLines: false })).toEqual(records);
    }
    expect(presentation.resolve(records, { sourceId: 'B', index: 0 }).plotObjectId).toBe('8');
    expect(presentation.resolve([{ index: 0, connectLines: true }], { sourceId: 'legacy', index: 0 }).connectLines).toBe(true);
    expect(presentation.resolve([records[0], records[0]], { plotObjectId: 7 })).toBeNull();
    expect(presentation.resolve([records[0], { ...records[1], plotObjectId: 7 }],
      { plotObjectId: 7, sourceId: 'A' })).toBeNull();
  });

  test('rejects ambiguous plot occurrences, invalid view rows and removed source observations', () => {
    const record = { plotObjectId: 7, sourceId: 'A', observations: [{ sourceRowId: 4, markerRGBA: [255, 0, 0, 255] }] };
    const point = { plotObjectId: 7, rowIndex: 1 };
    const projection = { rowPlan: { headerRows: 1, keys: ['0:4'] } };
    expect(presentation.createObservationResolver([record, record], projection)(point)).toBeNull();
    expect(presentation.createObservationResolver([record], projection, { sourceRecord: { rowIds: [0, 9] } })(point)).toBeNull();
    expect(presentation.createObservationResolver([record], {
      ...projection, rowPlan: { headerRows: 1, keys: ['invalid:4'] },
      width: 1, cells: [[0], [1]], sourceRowIds: [0, 4]
    })(point)).toBeNull();
    expect(presentation.createObservationResolver([record], projection)(point).sourceRowId).toBe(4);
  });

  test('keeps family roles distinct', () => {
    const survival = presentation.normalize([{ dataSetId: 'curve-1' }], {
      role: 'survival-curve',
      family: 'survival'
    });
    const slice = presentation.normalize([{ id: 'slice:0', visible: false }], {
      role: 'slice',
      family: 'pie'
    });

    expect(survival[0]).toEqual(expect.objectContaining({ role: 'survival-curve', family: 'survival' }));
    expect(slice[0]).toEqual(expect.objectContaining({ role: 'slice', family: 'pie', visible: false }));
  });

  test('preserves native plot identity separately from dataset identity', () => {
    const records = presentation.normalize([{
      plotObjectId: 17,
      dataSetId: 'dataset-a',
      connectLines: true
    }]);

    expect(records[0]).toEqual(expect.objectContaining({
      id: '17',
      plotObjectId: '17',
      sourceId: 'dataset-a'
    }));
    expect(presentation.resolve(records, { sourceId: 'dataset-a' }).plotObjectId).toBe('17');
  });

  test('preserves numeric zero as a native plot identity', () => {
    const records = presentation.normalize([{ plotObjectId: 0, dataSetId: 'dataset-a' }]);

    expect(records[0]).toEqual(expect.objectContaining({ plotObjectId: '0' }));
    expect(presentation.keyFor(records[0])).toBe('plot:0');
    expect(presentation.resolve(records, { plotObjectId: 0 }).plotObjectId).toBe('0');
  });

  test('resolves repeated dataset records by native plot identity', () => {
    const records = presentation.normalize([
      { plotObjectId: 17, dataSetId: 'dataset-a', connectLines: false },
      { plotObjectId: 29, dataSetId: 'dataset-a', connectLines: true }
    ]);

    expect(presentation.resolve(records, { plotObjectId: 29 }).connectLines).toBe(true);
  });

  test('resolves repeated dataset records by their source occurrence', () => {
    const records = presentation.normalize([
      { plotObjectId: 17, dataSetId: 'dataset-a', connectLines: false },
      { plotObjectId: 29, dataSetId: 'dataset-a', connectLines: true }
    ]);

    expect(presentation.resolve(records, { sourceId: 'dataset-a', index: 1 }).plotObjectId)
      .toBe('29');
  });

  test('creates a shared plot key before dataset fallback', () => {
    expect(presentation.keyFor({ plotObjectId: 29, dataSetId: 'dataset-a', index: 1 }))
      .toBe('plot:29');
    expect(presentation.keyFor({ dataSetId: 'dataset-a', index: 1 }))
      .toBe('dataset:dataset-a:1');
  });

  test('rejects ambiguous repeated-dataset patches and accepts an explicit occurrence', () => {
    const records = presentation.normalize([
      { plotObjectId: 17, dataSetId: 'dataset-a', connectLines: true },
      { plotObjectId: 29, dataSetId: 'dataset-a', connectLines: true }
    ]);

    const ambiguous = presentation.patch(records, { sourceId: 'dataset-a' }, { connectLines: false });
    expect(ambiguous.map(record => record.connectLines)).toEqual([true, true]);
    const patched = presentation.patch(records, { sourceId: 'dataset-a', index: 1 }, { connectLines: false });
    expect(patched.map(record => record.connectLines)).toEqual([true, false]);
  });
});
