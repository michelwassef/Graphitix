describe('dataViewPersistence raw-data and lite-archive contract', () => {
  beforeEach(() => {
    jest.resetModules();
    window.Shared = {};
    require('../../js/shared/dataViewPersistence.js');
  });

  afterEach(() => {
    delete window.Shared;
  });

  test('computed output reconciliation preserves the scientific source and refuses unrelated changes', () => {
    const { reconcileComputedOutputGraph, HEATMAP_NUMERICAL_VERSION } = window.Shared.dataViewPersistence;
    const exclusions = {rows:[2],cols:[],cells:[]}, filters = {version:1,columns:{}};
    const raw = {id:'raw',kind:'raw',data:[['A'],[10],[100]],revision:4,readOnly:false,exclusions,filters};
    const result = {id:'corr',kind:'derived',data:[['A'],[1]],readOnly:false,sourceViewId:'raw',
      sourceDatasetRevision:4,computationKey:'heatmap:correlation-matrix',replayable:false,
      shareExclusions:false,transformSpec:{type:'heatmapCorrelationMatrix',numericalVersion:HEATMAP_NUMERICAL_VERSION}};
    const graph = (views,activeViewId='raw') => ({views,activeViewId,sharedExclusions:exclusions});
    const contract = {computationKey:result.computationKey,transformType:result.transformSpec.type,expectOutput:true};
    const source = {viewId:'raw',revision:4};
    const compact = {data:raw.data,exclusions,filters};
    const created = reconcileComputedOutputGraph(compact,graph([raw,result]),contract,source);
    expect(created.dataViews.views).toEqual([raw,result]);
    const old = {...compact,dataViews:graph([raw,result],'corr'),activeDataViewId:'corr',
      exclusions:{rows:[],cols:[],cells:[]}};
    const removed = reconcileComputedOutputGraph(old,graph([raw]),{...contract,expectOutput:false},source);
    expect(removed).toEqual({dataViews:undefined,activeDataViewId:undefined,exclusions,filters});
    const {filters: omittedFilters, ...compactRaw} = raw;
    const linkedRaw = {...compactRaw,title:'log10(x)',readOnly:true};
    const hydratedRaw = {...linkedRaw,sourceViewId:null,transformSpec:null,transformOptions:null,
      replayable:false,replayProof:null,sourceDataStale:false,computationKey:'',sourceDatasetRevision:null,
      summary:null,filters:omittedFilters,createdAt:123};
    const linked = {...compact,dataViews:graph([linkedRaw]),activeDataViewId:'raw'};
    expect(reconcileComputedOutputGraph(linked,graph([hydratedRaw,result]),contract,source).dataViews.views)
      .toEqual([hydratedRaw,result]);
    expect(reconcileComputedOutputGraph(linked,graph([{...hydratedRaw,filters:{version:1,columns:{0:{}}}},result]),
      contract,source)).toBeNull();
    expect(reconcileComputedOutputGraph(linked,graph([{...hydratedRaw,readOnly:false},result]),contract,source)).toBeNull();
    const updated = {...result,data:[['A'],[0.8]]};
    expect(reconcileComputedOutputGraph(old,graph([raw,updated],'corr'),contract,source).dataViews.views[1]).toEqual(updated);
    expect(reconcileComputedOutputGraph(old,graph([raw,{...result,sourceDatasetRevision:3}],'corr'),contract,source)).toBeNull();
    expect(reconcileComputedOutputGraph(old,graph([{...raw,exclusions:null},result],'corr'),contract,source)).toBeNull();
    expect(reconcileComputedOutputGraph(old,graph([{...raw,data:[['A'],[9],[100]]},result],'corr'),contract,source)).toBeNull();
    expect(reconcileComputedOutputGraph(old,graph([raw,result,{...result,id:'other',computationKey:'other'}],'corr'),contract,source)).toBeNull();
    expect(reconcileComputedOutputGraph(old,graph([raw,result],'corr'),contract,{...source,revision:3})).toBeNull();
  });

  test('saved scientific source follows current selected lineage, never a Raw fallback', () => {
    const {resolveSavedAnalysisSource} = window.Shared.dataViewPersistence;
    const raw = {id:'raw',kind:'raw',revision:4,data:[['A'],[10],[100]],exclusions:{rows:[2]}};
    const log = {id:'log',kind:'derived',sourceViewId:'raw',sourceDatasetRevision:4,revision:1,
      transformSpec:{type:'log10'},data:[['A'],[1],[2]],exclusions:{rows:[1]}};
    const report = {id:'report',kind:'derived',sourceViewId:'log',sourceDatasetRevision:1,revision:0,
      transformSpec:{type:'descriptiveStatistics',presentationOnly:true,runtimeOnly:true},
      replayable:false,computationKey:'test:report',data:[['N'],[2]],exclusions:{rows:[]}};
    const payload = (selected, views = [raw,log,report]) => ({
      data:raw.data,activeDataViewId:selected,dataViews:{activeViewId:selected,views}
    });
    const compact = {data:raw.data,exclusions:raw.exclusions};
    expect(resolveSavedAnalysisSource(compact)).toEqual({selectedViewId:'raw',viewId:'raw',data:raw.data,
      exclusions:raw.exclusions,filters:null});
    expect(resolveSavedAnalysisSource({...compact,activeDataViewId:'log'})).toBeNull();
    expect(resolveSavedAnalysisSource(payload('log'))).toEqual({selectedViewId:'log',viewId:'log',
      data:log.data,exclusions:log.exclusions,filters:null});
    expect(resolveSavedAnalysisSource({...payload('log'),exclusions:{rows:[2]}}).exclusions).toEqual({rows:[2]});
    expect(resolveSavedAnalysisSource({...payload('report'),exclusions:{rows:[]}})).toEqual({
      selectedViewId:'report',viewId:'log',data:log.data,exclusions:log.exclusions,filters:null});
    expect(resolveSavedAnalysisSource(payload('missing'))).toBeNull();
    for(const bad of [{sourceDataStale:true},{sourceDatasetRevision:3},{data:undefined}]){
      expect(resolveSavedAnalysisSource(payload('log',[raw,{...log,...bad}]))).toBeNull();
    }
    expect(resolveSavedAnalysisSource({...payload('log'),activeDataViewId:'raw'})).toBeNull();
    expect(resolveSavedAnalysisSource(payload('report',[raw,{...log,sourceDataStale:true},report]))).toBeNull();
    expect(resolveSavedAnalysisSource(payload('log',[raw,log,log]))).toBeNull();
  });

  test('retains computed primary identity even when no secondary views exist', () => {
    const {shouldPersistDataViews} = window.Shared.dataViewPersistence;
    const raw = {id:'raw',kind:'raw',title:'Raw',data:[['X'],[1]]};
    expect(shouldPersistDataViews(null)).toBe(false);
    expect(shouldPersistDataViews({views:[]})).toBe(false);
    expect(shouldPersistDataViews({views:[raw]})).toBe(false);
    expect(shouldPersistDataViews({views:[{...raw,readOnly:true,title:'log10(X)'}]})).toBe(true);
    expect(shouldPersistDataViews({views:[raw,{id:'result',kind:'derived'}]})).toBe(true);
  });

  test('prefers the serialized Raw view over the active derived projection', () => {
    const persistence = window.Shared.dataViewPersistence;
    const raw = [['Value'], [10], [100]];
    const derived = [['Value'], [1], [2]];
    const serialized = {
      activeViewId: 'view-2',
      views: [
        { id: 'raw', kind: 'raw', title: 'Raw', data: raw },
        { id: 'view-2', kind: 'derived', title: 'Log10', sourceViewId: 'raw', data: derived }
      ]
    };

    expect(persistence.resolveRawDataForPersistence(serialized, derived)).toBe(raw);
  });

  test('computed output verifies explicitly non-replayable component-generated correlation views', () => {
    const persistence=window.Shared.dataViewPersistence;
    const raw={id:'raw',kind:'raw',readOnly:false,revision:3,data:[['A','B'],[1,2],[2,4]]};
    const output=[['Column','A','B'],['A',1,1],['B',1,1]];
    const view={id:'view-1',kind:'derived',readOnly:false,sourceViewId:'raw',
      sourceDatasetRevision:3,revision:0,sourceDataStale:false,
      computationKey:'heatmap:correlation-matrix',replayable:false,replayProof:null,
      transformSpec:{type:'heatmapCorrelationMatrix',numericalVersion:persistence.HEATMAP_NUMERICAL_VERSION,
        axis:'columns',method:'pearson',useAbsolute:false},
      transformOptions:{},data:output.map(row=>row.slice())};
    const expected={computationKey:view.computationKey,transformType:view.transformSpec.type,
      replayable:false,runtimeOnly:false,data:output};
    const verify=(v,e=expected)=>persistence.verifyComputedViewOutput([raw,v],v,e);
    expect(verify(view)).toBe(true);
    expect(verify(view,{...expected,runtimeOnly:undefined})).toBe(false);
    expect(verify({...view,sourceDatasetRevision:2})).toBe(false);
    expect(verify({...view,sourceDataStale:true})).toBe(false);
    expect(verify({...view,replayable:true})).toBe(false);
    expect(verify({...view,transformSpec:{...view.transformSpec,runtimeOnly:true}})).toBe(false);
    expect(verify({...view,transformSpec:{...view.transformSpec,numericalVersion:1}})).toBe(false);
    expect(verify({...view,data:[output[0],['A',1,0],output[2]]})).toBe(false);
    const replayRecipe={...view,transformSpec:{type:'log10'}};
    expect(verify(replayRecipe,{...expected,transformType:'log10'})).toBe(false);
    expect(persistence.isViewReplayable(view)).toBe(false);
  });

  test('obsolete Heatmap numerical results remain recoverable but cannot be current', () => {
    const persistence = window.Shared.dataViewPersistence;
    const raw = {id:'raw', kind:'raw', data:[['A','B'],[1e12,1e12+1]], revision:3};
    const legacy = {id:'old', kind:'derived', sourceViewId:'raw', sourceDatasetRevision:3,
      data:[['A','B'],[1e12,1e12+1]], transformSpec:{type:'heatmapMaterialized', dataTransformState:{adjust:{normalizeRows:true}}}};
    const current = {...legacy, id:'new', data:[['A','B'],[-0.7071067811865475,0.7071067811865475]],
      transformSpec:{...legacy.transformSpec, numericalVersion:persistence.HEATMAP_NUMERICAL_VERSION}};
    const child = {...legacy, id:'child', sourceViewId:'old', transformSpec:{type:'external-analysis'}};
    const owners = [raw, legacy, current, child];
    const restored = persistence.recomputeDependents(owners, 'raw', {preserveMaterialized:true,reuseCurrent:true}).views;
    expect(restored.find(v=>v.id==='old').sourceDataStale).toBe(true);
    expect(restored.find(v=>v.id==='old').data).toEqual(legacy.data);
    expect(restored.find(v=>v.id==='child').sourceDataStale).toBe(true);
    expect(restored.find(v=>v.id==='new').sourceDataStale).not.toBe(true);
    expect(legacy.sourceDataStale).toBeUndefined();
  });

  test('uses the first serialized view for legacy DataViews without an explicit Raw stamp', () => {
    const persistence = window.Shared.dataViewPersistence;
    const raw = [['Value'], [10]];
    const derived = [['Value'], [1]];
    const serialized = {
      activeViewId: 'filtered',
      views: [
        { id: 'base', title: 'Original', data: raw },
        { id: 'filtered', title: 'Filtered', data: derived }
      ]
    };

    expect(persistence.resolveRawDataForPersistence(serialized, derived)).toBe(raw);
  });

  test.each([
    { kind: 'derived', sourceViewId: 'raw' },
    { sourceViewId: 'raw' },
    { transformSpec: { type: 'external-analysis' } }
  ])('never promotes an orphan analysis to Raw: %j', descriptor => {
    const persistence = window.Shared.dataViewPersistence;
    const orphan = { id: 'result', data: [[9]], ...descriptor };
    const saved = { version: 4, views: [orphan] };
    const fallback = [[3]];
    expect(persistence.findRawView(saved)).toBeNull();
    expect(persistence.resolveRawDataForPersistence(saved, fallback)).toBe(fallback);
    expect(persistence.isViewLineageCurrent(saved.views, orphan.id)).toBe(false);
    expect(persistence.recomputeDependents(saved.views, 'raw', {
      preserveMaterialized: true, reuseCurrent: true
    }).views[0].sourceDataStale).toBe(true);
    expect(persistence.prepareDataViewsForLiteArchive(saved).views[0].data).toEqual([[9]]);
    expect(orphan.sourceDataStale).toBeUndefined();
  });

  test('preserves the payload fallback when no serialized Raw matrix is available', () => {
    const persistence = window.Shared.dataViewPersistence;
    const fallback = { labelA: 'A', listA: 'GENE1' };

    expect(persistence.resolveRawDataForPersistence(null, fallback)).toBe(fallback);
    expect(persistence.resolveRawDataForPersistence({ views: [{ id: 'raw', kind: 'raw' }] }, fallback)).toBe(fallback);
  });

  test('classifies only archive-replayable transform specifications as replayable', () => {
    const persistence = window.Shared.dataViewPersistence;

    expect(persistence.isTransformSpecReplayable({ type: 'log10' })).toBe(true);
    expect(persistence.isTransformSpecReplayable({ type: 'formula', expression: 'x + 1' })).toBe(true);
    expect(persistence.isTransformSpecReplayable({
      type: 'pipeline',
      specs: [{ type: 'add', value: 1 }, { type: 'log2', pseudoCount: 1 }]
    })).toBe(true);

    expect(persistence.isTransformSpecReplayable({ type: 'residuals', runtimeOnly: true })).toBe(false);
    expect(persistence.isTransformSpecReplayable({ type: 'histogramFrequency' })).toBe(false);
    expect(persistence.isTransformSpecReplayable({
      type: 'pipeline',
      specs: [{ type: 'add', value: 1 }, { type: 'heatmapMaterialized' }]
    })).toBe(false);
  });

  test('does not trust a replayable=true stamp when the current loader cannot replay the transform', () => {
    const persistence = window.Shared.dataViewPersistence;

    expect(persistence.isViewReplayable({
      id: 'specialized',
      kind: 'derived',
      replayable: true,
      transformOptions: {},
      transformSpec: { type: 'heatmapMaterialized' }
    })).toBe(false);
    expect(persistence.isViewReplayable({
      id: 'edited',
      kind: 'derived',
      replayable: false,
      transformOptions: { headerRows: 1 },
      transformSpec: { type: 'add', value: 1 }
    })).toBe(false);
    expect(persistence.isViewReplayable({
      id: 'missing-options',
      kind: 'derived',
      replayable: true,
      transformSpec: { type: 'add', value: 1 }
    })).toBe(false);
  });

  test('lite archives strip Raw but retain unproved, materialized and edited derived matrices', () => {
    const persistence = window.Shared.dataViewPersistence;
    const serialized = {
      version: 3,
      activeViewId: 'materialized',
      views: [
        { id: 'raw', kind: 'raw', data: [['RAW']] },
        {
          id: 'replayable',
          kind: 'derived',
          sourceViewId: 'raw',
          replayable: true,
          transformOptions: { headerRows: 1, startCol: 1 },
          transformSpec: { type: 'add', value: 1 },
          data: [['REPLAYABLE']]
        },
        {
          id: 'materialized',
          kind: 'derived',
          sourceViewId: 'raw',
          replayable: false,
          transformOptions: null,
          transformSpec: { type: 'heatmapMaterialized' },
          data: [['MATERIALIZED']]
        },
        {
          id: 'edited',
          kind: 'derived',
          sourceViewId: 'raw',
          replayable: false,
          transformOptions: { headerRows: 1, startCol: 1 },
          transformSpec: { type: 'log10' },
          data: [['USER-EDITED']]
        }
      ]
    };

    const lite = persistence.prepareDataViewsForLiteArchive(serialized);
    expect(Object.prototype.hasOwnProperty.call(lite.views[0], 'data')).toBe(false);
    expect(lite.views[1].data).toEqual([['REPLAYABLE']]);
    expect(lite.views[2].data).toEqual([['MATERIALIZED']]);
    expect(lite.views[3].data).toEqual([['USER-EDITED']]);

    const config = persistence.stripAllDataViewMatrices(serialized);
    expect(config.views.every(view => !Object.prototype.hasOwnProperty.call(view, 'data'))).toBe(true);
  });

  test('does not reuse a revision-matched cache whose parent analysis is stale', () => {
    const persistence = window.Shared.dataViewPersistence;
    const records = [
      { id: 'raw', kind: 'raw', revision: 3, data: [[12]] },
      {
        id: 'analysis', kind: 'derived', sourceViewId: 'raw',
        revision: 5, sourceDatasetRevision: 2, sourceDataStale: true,
        replayable: false, transformSpec: { type: 'runtime-only' }, data: [[7]]
      },
      {
        id: 'child', kind: 'derived', sourceViewId: 'analysis',
        revision: 8, sourceDatasetRevision: 5, sourceDataStale: false,
        replayable: true, transformSpec: { type: 'add', value: 7 },
        transformOptions: {}, data: [[14]]
      }
    ];
    const result = persistence.recomputeDependents(records, 'raw', {
      preserveMaterialized: true, reuseCurrent: true
    });
    expect(result.unavailable).toEqual(['analysis', 'child']);
    expect(result.views[2].sourceDataStale).toBe(true);
    expect(records[2].sourceDataStale).toBe(false);
  });

  test('preserves a materialized cache only while its source is current', () => {
    const persistence = window.Shared.dataViewPersistence;
    const records = [
      { id: 'raw', kind: 'raw', revision: 2, data: [[3]] },
      {
        id: 'materialized', kind: 'derived', sourceViewId: 'raw',
        revision: 4, sourceDataStale: false, replayable: false,
        transformSpec: { type: 'external-analysis' }, data: [[9]]
      }
    ];
    const good = persistence.recomputeDependents(records, 'raw', {
      preserveMaterialized: true, reuseCurrent: true
    });
    expect(good.unavailable).toEqual([]);
    expect(good.views[1].data).toEqual([[9]]);
    const orphan = persistence.recomputeDependents([records[1]], 'raw', {
      preserveMaterialized: true, reuseCurrent: true
    });
    expect(orphan.views[0].sourceDataStale).toBe(true);
  });

  test('retains replayable matrices when their source lineage cannot be reconstructed', () => {
    const persistence = window.Shared.dataViewPersistence;
    const serialized = {
      version: 3,
      activeViewId: 'child',
      views: [
        { id: 'raw', kind: 'raw', data: [['RAW']] },
        {
          id: 'child',
          kind: 'derived',
          sourceViewId: 'deleted-source',
          replayable: true,
          transformOptions: { headerRows: 0, startCol: 0 },
          transformSpec: { type: 'add', value: 1 },
          data: [['CHILD-MATERIALIZED']]
        }
      ]
    };

    const lite = persistence.prepareDataViewsForLiteArchive(serialized);
    expect(lite.views[1].data).toEqual([['CHILD-MATERIALIZED']]);
  });

  test('retains replayable matrices when source lineage is cyclic', () => {
    const persistence = window.Shared.dataViewPersistence;
    const serialized = {
      version: 3,
      activeViewId: 'view-a',
      views: [
        { id: 'raw', kind: 'raw', data: [['RAW']] },
        {
          id: 'view-a',
          kind: 'derived',
          sourceViewId: 'view-b',
          replayable: true,
          transformOptions: { headerRows: 0, startCol: 0 },
          transformSpec: { type: 'add', value: 1 },
          data: [['A-MATERIALIZED']]
        },
        {
          id: 'view-b',
          kind: 'derived',
          sourceViewId: 'view-a',
          replayable: true,
          transformOptions: { headerRows: 0, startCol: 0 },
          transformSpec: { type: 'subtract', value: 1 },
          data: [['B-MATERIALIZED']]
        }
      ]
    };

    const lite = persistence.prepareDataViewsForLiteArchive(serialized);
    expect(lite.views[1].data).toEqual([['A-MATERIALIZED']]);
    expect(lite.views[2].data).toEqual([['B-MATERIALIZED']]);
  });

  test('retains an unproved replayable child whose source is retained materialized data', () => {
    const persistence = window.Shared.dataViewPersistence;
    const serialized = {
      version: 3,
      activeViewId: 'child',
      views: [
        { id: 'raw', kind: 'raw', data: [['RAW']] },
        {
          id: 'materialized',
          kind: 'derived',
          sourceViewId: 'raw',
          replayable: false,
          transformOptions: null,
          transformSpec: { type: 'heatmapMaterialized' },
          data: [['BASE-MATERIALIZED']]
        },
        {
          id: 'child',
          kind: 'derived',
          sourceViewId: 'materialized',
          replayable: true,
          transformOptions: { headerRows: 0, startCol: 0 },
          transformSpec: { type: 'add', value: 1 },
          data: [['CHILD-REPLAYABLE']]
        }
      ]
    };

    const lite = persistence.prepareDataViewsForLiteArchive(serialized);
    expect(lite.views[1].data).toEqual([['BASE-MATERIALIZED']]);
    expect(lite.views[2].data).toEqual([['CHILD-REPLAYABLE']]);
  });

});

describe('DataViews malformed-lineage recovery', () => {
  beforeEach(() => {
    jest.resetModules();
    window.Shared = {};
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataTransforms.js');
    require('../../js/shared/dataViews.js');
  });

  afterEach(() => { delete window.Shared; });

  test('compact replay restores certified revisions throughout a chain but advances changed inputs', () => {
    const persistence = window.Shared.dataViewPersistence;
    const manager = window.Shared.dataViews.createManager({componentKey: 'box', initialData: [['A'], [2], [4]]});
    const first = manager.applyTransform({type: 'add', value: 1}, {sourceViewId: 'raw', headerRows: 1});
    expect(first.ok).toBe(true);
    const second = manager.applyTransform({type: 'multiply', value: 2}, {sourceViewId: first.view.id, headerRows: 1});
    expect(second.ok).toBe(true);
    const original = manager.serialize({includeData: true});
    const compact = persistence.prepareDataViewsForLiteArchive(original);
    const records = compact.views.map((view, index) => index === 0 ? original.views[0] : view);
    expect(records.slice(1).every(view => !Object.hasOwn(view, 'data'))).toBe(true);
    const restored = persistence.recomputeDependents(records, 'raw', {reuseCurrent: true, preserveMaterialized: true});
    expect(restored.views).toEqual(original.views);
    const changed = records.map((view, index) => index === 0
      ? {...view, revision: view.revision + 1, data: [['A'], [3], [4]]} : view);
    const updated = persistence.recomputeDependents(changed, 'raw', {reuseCurrent: true, preserveMaterialized: true});
    expect(updated.views.slice(1).map(view => view.revision)).toEqual(original.views.slice(1).map(view => view.revision + 1));
    expect(updated.views[2].data).not.toEqual(original.views[2].data);
    manager.destroy();
  });

  test('orphan matrices remain recoverable but are never marked current', () => {
    const views = [
      { id: 'raw', kind: 'raw', revision: 2, data: [[3]] },
      { id: 'orphan', kind: 'derived', sourceViewId: 'missing',
        revision: 5, sourceDataStale: false, data: [[8]] },
      { id: 'child', kind: 'derived', sourceViewId: 'orphan',
        revision: 6, sourceDataStale: false, data: [[9]] }
    ];
    const result = window.Shared.dataViewPersistence.recomputeDependents(views, 'raw', {
      reuseCurrent: true, preserveMaterialized: true
    });
    expect(result.unavailable).toEqual(['orphan', 'child']);
    expect(result.views[2].sourceDataStale).toBe(true);
    expect(result.views[1].data).toEqual([[8]]);
    expect(views[1].sourceDataStale).toBe(false);
  });

  test('cyclic derived view chains invalidate safely rather than aborting reopen', () => {
    const views = [
      { id: 'raw', kind: 'raw', revision: 1, data: [[3]] },
      { id: 'a', kind: 'derived', sourceViewId: 'b', data: [[4]] },
      { id: 'b', kind: 'derived', sourceViewId: 'a', data: [[5]] },
      { id: 'unrelated', kind: 'derived', sourceViewId: 'raw', data: [[6]] }
    ];
    const manager = window.Shared.dataViews.createManager({ componentKey: 'box', initialData: [] });
    expect(manager.deserialize({ version: 4, activeViewId: 'a', views }, {
      silent: true, activate: false
    })).toBe(true);
    expect(manager.getActiveViewId()).toBe('raw');
    expect(manager.getView('a').sourceDataStale).toBe(true);
    expect(manager.getView('b').sourceDataStale).toBe(true);
    expect(manager.getView('unrelated').sourceDataStale).toBe(false);
    manager.destroy();
  });

  test('legacy positional Raw entries without kind or id raw remain valid', () => {
    const views = [
      { id: 'original', revision: 2, data: [[2]] },
      { id: 'analysis', kind: 'derived', sourceViewId: 'raw', revision: 3,
        sourceDatasetRevision: 2, data: [[3]], sourceDataStale: false }
    ];
    const result = window.Shared.dataViewPersistence.recomputeDependents(views, 'raw', {
      reuseCurrent: true, preserveMaterialized: true
    });
    expect(result.unavailable).toEqual([]);
    expect(result.views[1].sourceDataStale).toBe(false);
  });
});

describe('DataViews release lineage and exclusion ownership', () => {
  beforeEach(() => {
    jest.resetModules();
    window.Shared = {};
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataTransforms.js');
    require('../../js/shared/dataViews.js');
  });

  afterEach(() => { delete window.Shared; });

  test('does not discard replayable cached matrices below a stale or mismatched parent', () => {
    const persistence = window.Shared.dataViewPersistence;
    const serial = { version: 4, views: [
      { id: 'raw', kind: 'raw', revision: 4, data: [[2]] },
      { id: 'analysis', kind: 'derived', sourceViewId: 'raw', revision: 8,
        sourceDatasetRevision: 3, sourceDataStale: false, data: [[4]] },
      { id: 'child', kind: 'derived', sourceViewId: 'analysis', revision: 2,
        sourceDatasetRevision: 8, sourceDataStale: false, replayable: true,
        transformSpec: { type: 'add', value: 1 }, transformOptions: {}, data: [[5]] }
    ] };
    expect(persistence.isViewLineageCurrent(serial.views, 'child')).toBe(false);
    expect(persistence.prepareDataViewsForLiteArchive(serial).views[2].data).toEqual([[5]]);
    expect(serial.views[2].data).toEqual([[5]]);
    serial.views[1].sourceDatasetRevision = 4;
    expect(persistence.isViewLineageCurrent(serial.views, 'child')).toBe(true);
    expect(persistence.prepareDataViewsForLiteArchive(serial).views[2]).toHaveProperty('data');
    serial.views[2].replayProof = persistence.createReplayProof(
      serial.views[1].data, serial.views[2].data, serial.views[2].transformSpec, serial.views[2].transformOptions);
    expect(persistence.prepareDataViewsForLiteArchive(serial).views[2]).not.toHaveProperty('data');
  });

  test('refuses new calculations that lack a certified source chain', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'box', initialData: [[3]] });
    expect(manager.createDerivedView({ sourceViewId: 'nonexistent', data: [[4]] })).toBeNull();
    manager.deserialize({ version: 4, views: [
      { id: 'raw', kind: 'raw', revision: 2, data: [[3]] },
      { id: 'stale', kind: 'derived', sourceViewId: 'raw', revision: 4,
        sourceDatasetRevision: 1, data: [[4]] }
    ] }, { silent: true, activate: false });
    expect(manager.createDerivedView({ sourceViewId: 'stale', data: [[5]] })).toBeNull();
    expect(manager.publishComputedView({ sourceViewId: 'stale', expectedSourceRevision: manager.getView('stale').revision, data: [[5]],
      computationKey: 'test', transformSpec: { type: 'test-result' } })).toBeNull();
    expect(manager.applyTransform({ type: 'add', value: 1 }, { sourceViewId: 'stale' }).ok).toBe(false);
    manager.destroy();
  });

  test('exclusion sharing changes invalidate nonreplayable descendants without leaking to another manager', () => {
    const make = () => {
      const manager = window.Shared.dataViews.createManager({ componentKey: 'scatter', initialData: [[5]] });
      const parent = manager.createDerivedView({ sourceViewId: 'raw', data: [[5]], activate: false });
      const child = manager.createDerivedView({ sourceViewId: parent.id, data: [[7]], activate: false });
      return { manager, parent, child };
    };
    const a = make();
    const b = make();
    const revision = a.parent.revision;
    expect(a.manager.setViewExclusionSharing(a.parent.id, false, { exclusions: { '0': true } })).toBe(true);
    expect(a.parent.revision).toBe(revision + 1);
    expect(a.child.sourceDataStale).toBe(true);
    expect(b.child.sourceDataStale).toBe(false);
    expect(a.manager.getView(a.child.id).data).toEqual([[7]]);
    a.manager.destroy();
    b.manager.destroy();
  });
});

describe('DataViews transactional restoration and owner-local descriptors', () => {
  beforeEach(() => {
    jest.resetModules();
    window.Shared = {};
    require('../../js/shared/dataTransforms.js');
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataViews.js');
  });

  afterEach(() => { delete window.Shared; });

  test('explicit Raw is authoritative even when serialized after a derived view', () => {
    const manager = window.Shared.dataViews.createManager({ initialData: [[0]] });
    const input = { version: 4, activeViewId: 'derived', views: [
      { id: 'derived', kind: 'derived', sourceViewId: 'raw', sourceDatasetRevision: 4,
        revision: 2, data: [[5]], transformSpec: { type: 'runtime-only' } },
      { id: 'raw', kind: 'raw', revision: 4, data: [[3]] }
    ] };
    expect(manager.deserialize(input, { silent: true })).toBe(true);
    expect(manager.getViews().map(view => view.id)).toEqual(['raw', 'derived']);
    expect(manager.getView('raw').data).toEqual([[3]]);
    expect(manager.getView('derived').sourceDataStale).toBe(false);
    expect(manager.getActiveViewId()).toBe('derived');
    manager.destroy();
  });

  test('duplicate identities abort before modifying the current owner', () => {
    const a = window.Shared.dataViews.createManager({ initialData: [[3]] });
    const b = window.Shared.dataViews.createManager({ initialData: [[4]] });
    a.createDerivedView({ data: [[5]], sourceViewId: 'raw', activate: false });
    const before = a.serialize({ includeData: true });
    const other = b.serialize({ includeData: true });
    expect(() => a.deserialize({ version: 4, views: [
      { id: 'raw', kind: 'raw', data: [[99]] },
      { id: 'same', kind: 'derived', data: [[6]] },
      { id: 'same', kind: 'derived', data: [[7]] }
    ] }, { silent: true })).toThrow(/duplicate data view identity/i);
    expect(a.serialize({ includeData: true })).toEqual(before);
    expect(b.serialize({ includeData: true })).toEqual(other);
    a.destroy(); b.destroy();
  });

  test('rejects a missing Raw record without changing the existing owner', () => {
    const manager = window.Shared.dataViews.createManager({ initialData: [[3]] });
    const before = manager.serialize({ includeData: true });
    const orphan = { id: 'result', kind: 'derived', sourceViewId: 'raw', data: [[9]] };
    expect(() => manager.deserialize({ version: 4, views: [orphan] }, {
      fallbackData: [[3]], silent: true
    })).toThrow(/missing Raw data view/i);
    expect(manager.serialize({ includeData: true })).toEqual(before);
    manager.destroy();
  });

  test('restoring the same archive into two managers never aliases nested descriptors', () => {
    const saved = { version: 4, views: [
      { id: 'raw', kind: 'raw', data: [[2]] },
      { id: 'v', kind: 'derived', sourceViewId: 'raw', data: [[4]],
        transformSpec: { type: 'external', nested: { flags: [true] } },
        summary: { notes: ['saved'] } }
    ] };
    const a = window.Shared.dataViews.createManager({ initialData: [] });
    const b = window.Shared.dataViews.createManager({ initialData: [] });
    a.deserialize(saved, { silent: true });
    b.deserialize(saved, { silent: true });
    expect(() => { a.getView('v').transformSpec.nested.flags[0] = false; }).toThrow(TypeError);
    expect(() => { a.getView('v').summary.notes[0] = 'edited'; }).toThrow(TypeError);
    const snapshot = a.serialize({ includeData: true });
    snapshot.views[1].transformSpec.nested.flags[0] = false;
    snapshot.views[1].summary.notes[0] = 'edited';
    expect(a.getView('v').transformSpec.nested.flags[0]).toBe(true);
    expect(a.getView('v').summary.notes[0]).toBe('saved');
    expect(b.getView('v').transformSpec.nested.flags[0]).toBe(true);
    expect(b.getView('v').summary.notes[0]).toBe('saved');
    expect(saved.views[1].transformSpec.nested.flags[0]).toBe(true);
    expect(saved.views[1].summary.notes[0]).toBe('saved');
    a.destroy(); b.destroy();
  });
  test('residual numerical versions and retirement preserve owner/source identity',()=>{
    const {dataViews,dataViewPersistence}=window.Shared;
    const a=dataViews.createManager({initialData:[[1]]}),b=dataViews.createManager({initialData:[[2]]});
    const type='qq-residuals',computationKey='scatter:residual-qq';
    for(const manager of [a,b]){
      const revision=manager.getView('raw').revision;
      expect(manager.publishComputedView({computationKey,sourceViewId:'raw',expectedSourceRevision:revision,data:[[3]],transformSpec:{type,runtimeOnly:true,numericalVersion:dataViewPersistence.REGRESSION_RESIDUAL_VERSION}})).toBeTruthy();
    }
    const view=a.getViews().find(v=>v.computationKey===computationKey),revision=a.getView('raw').revision;
    const saved=a.serialize({includeData:true});
    const old=saved.views.find(v=>v.id===view.id);
    delete old.transformSpec.numericalVersion;
    expect(dataViewPersistence.isViewLineageCurrent(saved.views,view.id)).toBe(false);
    expect(a.retireComputedView({computationKey,sourceViewId:'raw',expectedSourceRevision:revision+1,transformType:type})).toBe(false);
    const other=b.serialize({includeData:true});
    expect(a.retireComputedView({computationKey,sourceViewId:'raw',expectedSourceRevision:revision,transformType:type})).toBe(true);
    expect(a.getViews().some(v=>v.computationKey===computationKey)).toBe(false);
    expect(b.serialize({includeData:true})).toEqual(other);
    a.destroy();b.destroy();
  });

});
