'use strict';

const fs = require('node:fs');
const path = require('node:path');
const presentation = require('../../js/shared/datasetPresentation.js');
const sources = require('../../js/shared/linkedDatasets.js');
const { privateWitnessTest } = require('../../test-support/privateWitness');
const PRIVATE_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=private-native-fixture-provisioning] Private native file unavailable.';
const SCATTER_FIXTURE_PATH = path.join(__dirname, '../fixtures/prism-binary/v10/controlled/scatter-graph.prism');
const SCATTER_FIXTURE_KEY = 'GRAPHITIX_PRISM_DATASET_PRESENTATION_FIXTURE';
if (!process.env[SCATTER_FIXTURE_KEY] && fs.existsSync(SCATTER_FIXTURE_PATH)) {
  process.env[SCATTER_FIXTURE_KEY] = SCATTER_FIXTURE_PATH;
}
const privateNativePresentationTest = privateWitnessTest(
  test, SCATTER_FIXTURE_KEY, 'file', PRIVATE_WITNESS_REASON
);

describe('physical legend occurrence membership', () => {
  const model = presentation.legendOccurrences;
  const token = (source, kind, roles) => JSON.stringify(['xy-source-dataset-v1', source, kind, roles]);
  const key = (roles, native = {}) => model.key({datasetId:token('source','raw',roles)}, native);

  test('independent states follow physical roles, not labels or current order', () => {
    const a=key([1]), b=key([2]), c=key([3]), d=key([4]);
    const saved=model.withState(model.withState(model.withState(null,a,'hidden'),b,'absent'),c,'unresolved');
    const entries=[b,d,a,c].map(occurrenceId=>({label:'Same',occurrenceId}));
    expect(model.plan(entries,JSON.parse(JSON.stringify(saved))).map(e=>[e.occurrenceId,e.membership,e.legendSlot,e.membershipEditable]))
      .toEqual([[b,'absent',0,true],[d,'visible',1,true],[a,'hidden',2,true],[c,'unresolved',3,false]]);
    expect(model.plan([{occurrenceId:d}],saved)[0].explicitMembership).toBeNull();
    expect(model.withState(saved,a,null)).toEqual({[b]:'absent',[c]:'unresolved'});
    expect(saved[a]).toBe('hidden');
  });

  test('distinct native plot occurrences remain distinct; conflicting claims are unresolved', () => {
    const a=key([1],{sourceId:'dataset',plotObjectId:'0'});
    const b=key([1],{sourceId:'dataset',plotObjectId:'1'});
    const conflict=key([2],{sourceId:'other',plotObjectId:'0'});
    expect(model.plan([{occurrenceId:a},{occurrenceId:b}],{[a]:'hidden'}).map(e=>e.membership)).toEqual(['hidden','visible']);
    expect(model.plan([{occurrenceId:a},{occurrenceId:a},{occurrenceId:b},{occurrenceId:conflict},{}],null)
      .map(e=>e.membership)).toEqual(['unresolved','unresolved','visible','unresolved','unresolved']);
    expect(key([1],{sourceId:'dataset'})).toBeNull();
    expect(key([2,1])).toBeNull();
    expect(key([1,1])).toBeNull();
    expect(model.key({datasetId:token('source','summary',[2,1])})).not.toBeNull();
    expect(()=>model.normalize({[a]:'unsupported'})).toThrow('Invalid legend occurrence');
    expect(()=>model.normalize({'Same':'hidden'})).toThrow('Invalid legend occurrence');
  });

  test('proven source transfer preserves ordered typed roles and dormant requests, rejects collisions', () => {
    const a=key([1,2]), missing=key([9]);
    const typed=model.key({datasetId:token('source','summary',[2,1])});
    const mapped=model.transfer({[a]:'hidden',[typed]:'absent',[missing]:'unresolved'},'source','fork',new Map([[1,7],[2,5]]));
    const target=model.key({datasetId:token('fork','raw',[5,7])});
    const targetTyped=model.key({datasetId:token('fork','summary',[5,7])});
    expect(mapped).toEqual({[target]:'hidden',[targetTyped]:'absent',[missing]:'unresolved'});
    expect(()=>model.transfer({[a]:'hidden',[target]:'visible'},'source','fork',new Map([[1,7],[2,5]]))).toThrow('Ambiguous');
    expect(sources.parseXYSourceDatasetId(token('source','raw',[2,1]))).toBeNull();
  });

  test('authored source and custom text have independent intent even when equal or empty',()=>{
    const a=key([1]),b=key([2]),c=key([3]);
    const preferences=model.withText(model.withText(model.withText(null,a,{mode:'source'}),b,{mode:'custom',text:'Same'}),c,{mode:'custom',text:''});
    const candidates=[{occurrenceId:b,label:'Renamed'},{occurrenceId:c,label:''},{occurrenceId:a,label:'Renamed'}];
    const legacy=candidates.map(entry=>({...entry,label:'retained imported text'}));
    expect(model.project(legacy,candidates,null,preferences).map(entry=>entry.label)).toEqual(['Same','','Renamed']);
    expect(model.project(legacy,candidates,null,model.withText(preferences,a,null)).map(entry=>entry.label)).toEqual(['Same','','retained imported text']);
    expect(model.project([legacy[0]],[candidates[0],candidates[0]],null,preferences)[0].label).toBe('retained imported text');
    const transferred=model.transferText(preferences,'source','fork',new Map([[1,7],[2,8]]));
    expect(transferred).toEqual({[model.key({datasetId:token('fork','raw',[7])})]:{mode:'source'},[model.key({datasetId:token('fork','raw',[8])})]:{mode:'custom',text:'Same'},[c]:{mode:'custom',text:''}});
    expect(()=>model.normalizeText({[a]:{mode:'source',text:'guessed'}})).toThrow('Invalid legend text intent');
    expect(()=>model.normalizeText({[a]:{mode:'custom'}})).toThrow('Invalid legend text intent');
  });

  test('ordinary font tokens follow admitted occurrences and never infer legacy provenance',()=>{
    const a=key([1],{sourceId:'native::source',plotObjectId:'plot/1'});
    const b=key([2]), c=key([3]);
    const aFont=model.fontKey(a), bFont=model.fontKey(b);
    expect(aFont).not.toContain('::');
    expect(model.parseFontKey(aFont)).toBe(a);
    expect(model.parseFontKey('legend-0')).toBeNull();
    expect(model.parseFontKey('legend-occurrence:%')).toBeNull();
    const entries=model.plan([b,c,a].map(occurrenceId=>({label:'Same',occurrenceId})),{[c]:'unresolved'});
    expect(entries.map((entry,i)=>model.resolveFontKey(entry,i,{}))).toEqual([bFont,'legend-1',aFont]);
    const styles={'legend-0':{fontSize:'12px'},[aFont]:{fontSize:'30px'}};
    expect(model.resolveFontKey(entries[0],0,styles)).toBe('legend-0');
    expect(model.resolveFontKey(entries[2],2,styles)).toBe(aFont);
    expect(model.hasFonts(styles)).toBe(true);
    const transferred=model.transferFonts(styles,'source','fork',new Map([[1,7],[2,8]]));
    const remapped=model.fontKey(model.key({datasetId:token('fork','raw',[7])},{sourceId:'native::source',plotObjectId:'plot/1'}));
    expect(transferred).toEqual({'legend-0':styles['legend-0'],[remapped]:styles[aFont]});
    expect(()=>model.transferFonts({...styles,[remapped]:{}},'source','fork',new Map([[1,7],[2,8]]))).toThrow('Ambiguous');
  });
});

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

  test.each(['line','scatter'])('%s per-series uncertainty overrides keep only supported semantic fields',component=>{
    const source={xyUncertaintyDisplay:'bars',xyUncertaintyMetric:'ci',xyUncertaintyConfidenceLevel:.90,
      connectLines:false,seriesLabel:'retained-ordinary-style'};
    expect(presentation.normalizeXYSeriesUncertaintyOverride(source,component)).toEqual({
      xyUncertaintyDisplay:'bars',xyUncertaintyMetric:'ci',xyUncertaintyConfidenceLevel:.90
    });
    expect(presentation.normalizeXYSeriesUncertaintyOverride({...source,xyUncertaintyDisplay:'band'},'scatter'))
      .toEqual({xyUncertaintyMetric:'ci',xyUncertaintyConfidenceLevel:.90});
    expect(presentation.normalizeXYSeriesUncertaintyOverride({...source,xyUncertaintyMetric:'mixed'},component))
      .toEqual({xyUncertaintyDisplay:'bars',xyUncertaintyConfidenceLevel:.90});
  });

  test('per-series uncertainty resolves source identity and keeps dormant modes out of typed summaries',()=>{
    const record=presentation.normalize([{sourceId:'native',plotObjectId:'plot-1',xyPresentation:'individual'}])[0];
    const raw=presentation.resolveXYSeriesUncertaintySettings(record,'scatter',{
      display:'mixed',metric:'mixed',override:{xyUncertaintyDisplay:'bars'},
      metricOptions:[{value:'sd'},{value:'sem'},{value:'ci'},{value:'range'}]
    });
    expect(raw).toMatchObject({sourceDisplay:'individual',sourceMetric:'sd',display:'bars',metric:'sd'});
    const typed=presentation.resolveXYSeriesUncertaintySettings(record,'line',{
      schema:{format:{uncertainty:'sd'}},display:'bars',metric:'entered',
      override:{xyUncertaintyDisplay:'individual',xyUncertaintyMetric:'ci'},
      metricOptions:[{value:'entered'}]
    });
    expect(typed).toMatchObject({display:'bars',metric:'entered',displayOverride:null,metricOverride:null});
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

  test('series composition is exact-keyed, independent of source order and reversible',()=>{
    const keys=['group:0','group:1','group:2'];
    const styles={'group:0':{fill:'red'},'group:1':{fill:'green'},'group:2':{fill:'blue'}};
    const apply=(source,changes)=>Object.fromEntries(Object.entries({...source,...Object.fromEntries(Object.entries(changes)
      .map(([key,patch])=>[key,{...source[key],...patch}]))}).map(([key,style])=>[key,
        Object.fromEntries(Object.entries(style).filter(([,value])=>value!==undefined))]));
    expect(presentation.seriesPaintPlan(keys,styles)).toEqual({mode:'roles',keys,editable:true});
    const enabled=apply(styles,presentation.planSeriesPaintChange(keys,styles,{mode:'series'}));
    const moved=apply(enabled,presentation.planSeriesPaintChange(keys,enabled,{key:'group:0',position:2}));
    expect(presentation.seriesPaintPlan(keys,moved).keys).toEqual(['group:1','group:2','group:0']);
    const saved=JSON.parse(JSON.stringify(moved));
    expect(presentation.seriesPaintPlan(keys.slice().reverse(),saved).keys).toEqual(['group:1','group:2','group:0']);
    expect(presentation.seriesPaintPlan([...keys,'group:3'],saved).keys).toEqual(['group:1','group:2','group:0','group:3']);
    expect(presentation.seriesPaintPlan(['group:0','group:2'],saved).keys).toEqual(['group:2','group:0']);
    expect(presentation.planSeriesPaintChange(keys,saved,{key:'group:0',position:2})).toEqual({});
    expect(presentation.planSeriesPaintChange(['group:0','group:0'],saved,{mode:'series'})).toEqual({});
    expect(apply(saved,presentation.planSeriesPaintChange(keys,saved,{mode:'roles'}))).toEqual(styles);
    expect(keys).toEqual(['group:0','group:1','group:2']);
    expect(styles['group:0']).toEqual({fill:'red'});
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
    expect(migrated.linePresentationIdentity).toBe(2);
    expect(migrated.labelColors).toEqual({'group:0':'#0000ff','group:1':'#ff0000','group:2':'#ff0000'});
    expect(migrated.seriesStyles).toEqual({'group:0':{shape:'circle'},'group:1':{shape:'square'},'group:2':{shape:'square'}});
    expect(migrated.overlayStyles).toEqual({global:{width:2},bySeries:{'group:0':{visible:false},'group:1':{visible:true},'group:2':{visible:true}}});
    expect(config).toEqual(before);
    const reopened = JSON.parse(JSON.stringify(migrated));
    expect(presentation.migrateLineGroupStyles(reopened, ['Renamed', 'Renamed', 'A'])).toBe(reopened);
    const native = {...config, prismDatasetIds:['native-id']};
    expect(presentation.migrateLineGroupStyles(native, ['A'])).toMatchObject({
      linePresentationIdentity:2,labelColors:{'group:0':'#ff0000'}
    });
  });

  test('migrates native Line plot styles to their recorded group slots after reopen', () => {
    const config = {
      linePresentationIdentity: 2,
      prismDatasetPresentation: [
        { plotObjectId: 'plot-17', order: 1, role: 'dataset-series' },
        { plotObjectId: 'plot-09', order: 0, role: 'dataset-series' }
      ],
      labelColors: { 'plot:plot-17': '#0000ff', 'plot:plot-09': '#ff0000' },
      seriesStyles: {
        'plot:plot-17': { fill: '#0000ff', lineStroke: '#0000ff' },
        'plot:plot-09': { fill: '#ff0000', markerFill: '#ff0000' }
      },
      overlayStyles: { bySeries: { 'plot:plot-17': { visible: false } } }
    };
    const before = JSON.parse(JSON.stringify(config));
    const migrated = presentation.migrateLineGroupStyles(config, ['A', 'B']);
    expect(migrated).toMatchObject({
      linePresentationIdentity: 2,
      labelColors: { 'group:0': '#ff0000', 'group:1': '#0000ff' },
      seriesStyles: {
        'group:0': { fill: '#ff0000', markerFill: '#ff0000' },
        'group:1': { fill: '#0000ff', lineStroke: '#0000ff' }
      },
      overlayStyles: { bySeries: { 'group:1': { visible: false } } }
    });
    expect(config).toEqual(before);
    const reopened = JSON.parse(JSON.stringify(migrated));
    expect(presentation.migrateLineGroupStyles(reopened, ['Renamed A', 'Renamed B'])).toBe(reopened);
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

  privateNativePresentationTest('decodes bounded native observation records without mistaking label sequence for row identity', async () => {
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

  privateNativePresentationTest('does not enable row labels on an unlabeled native graph', async () => {
    const bytes = await fs.promises.readFile(SCATTER_FIXTURE_PATH);
    const zip = await require('../../libs/jszip.min').loadAsync(bytes);
    const member = Object.keys(zip.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
    const binary = require('../../js/shared/prismBinary');
    expect(binary.extractObservationPresentation(binary.parseOuter(await zip.file(member).async('uint8array')))
      .every(record => record.observations.every(item => !item.label?.visible))).toBe(true);
  });

  privateNativePresentationTest('requires plot activation and honors per-row label overrides even with cached rectangles', async () => {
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


describe('ordinary XY style address projection', () => {
  test('retains the selected style address independently of physical plot provenance', () => {
    expect(presentation.xySeriesStyleKey({styleKey:'group:1',plotObjectId:0,seriesId:'group:0',datasetIndex:0}))
      .toBe('group:1');
    expect(presentation.xySeriesStyleKey({styleKey:'group:0',plotObjectId:15,name:'duplicate'}))
      .toBe('group:0');
    expect(presentation.xySeriesStyleKey({styleKey:'group:1',plotObjectId:15,name:'duplicate'}))
      .toBe('group:1');
  });
  test('preserves existing native and raw unprojected address selection', () => {
    expect(presentation.xySeriesStyleKey({plotObjectId:0,seriesId:'group:2'})).toBe('group:2');
    expect(presentation.xySeriesStyleKey({seriesId:'group:2',datasetIndex:1})).toBe('group:1');
    expect(presentation.xySeriesStyleKey({datasetIndex:0})).toBe('group:0');
    expect(presentation.xySeriesStyleKey({name:'Control'})).toBe('Control');
    expect(presentation.xySeriesStyleKey()).toBeNull();
  });

  test('migrates only unambiguous dataset plot styles and refuses conflicting addresses',()=>{
    const records=[
      {role:'dataset-series',sourceId:'a',plotObjectId:'10',order:0},
      {role:'dataset-series',sourceId:'b',plotObjectId:'11',order:1},
      {role:'derived-curve',sourceId:'fit',plotObjectId:'12',order:2}
    ];
    expect(presentation.migratePlotSeriesStyles({
      'plot:10':{fill:'red'},'plot:12':{fill:'black'},'plot:12|source-row:1':{fill:'blue'}
    },records)).toEqual({
      'group:0':{fill:'red'},'plot:12':{fill:'black'},'plot:12|source-row:1':{fill:'blue'}
    });
    expect(presentation.migratePlotSeriesStyles({
      'plot:10':{fill:'red'},'group:0':{fill:'blue'}
    },records)).toBeNull();
    expect(presentation.migratePlotSeriesStyles({'plot:10':{}},[
      {...records[0],order:1},records[1]
    ])).toBeNull();
  });
});
