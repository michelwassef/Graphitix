'use strict';

const { createPayloadTabForSession, registerSessionAssignTabPayloadFixture } = require('../../test-support/sessionAssignTabPayloadTestSetup');

describe('session.assignTabPayload: assignment guards', () => {

  let session;

  registerSessionAssignTabPayloadFixture(value => { session = value; });

  const createTabWithPayload = () => createPayloadTabForSession(session);

  test.each(['box', 'scatter', 'survival'])('%s keeps pending results through visibility changes and rejects them after an input edit', async type => {
    require('../../js/shared/undo.js');
    require('../../js/shared/componentLifecycle.js');
    const tab = session.createTab({
      type, payload: { type, data: [['X'], [1]], config: {} },
      uiState: { toolbarActiveSection: 'general' }
    });
    const peer = createTabWithPayload();
    session.workspaceState.tabs.push(tab);
    session.workspaceState.activeTabId = tab.id;
    const root = document.createElement('section');
    root.dataset.workspaceTabId = tab.id;
    document.body.replaceChildren(root);
    window.Shared.workspaceTabs = { getMountedRoot: owner => owner === tab ? root : null };
    const lifecycle = window.Shared.componentLifecycle;
    const draw = lifecycle.beginOwnerDrawPublication(type, tab.id);
    expect(draw).toBeTruthy();
    const coverage = session.captureTabSaveCoverage(tab);
    const sessionRevision = session.workspaceState.sessionRevision;
    const pending = session.captureDerivedPublicationOwner(tab);
    const payload = tab.payload;

    expect(session.setPanelVisibility(peer, 'graph', false)).toBe(false);
    expect(session.setPanelVisibility(tab, 'graph', false)).toBe(true);
    expect(session.setPanelVisibility(tab, 'graph', false)).toBe(false);
    expect(tab.userRevision).toBe(coverage.userRevision + 1);
    expect(session.workspaceState.sessionRevision).toBe(sessionRevision + 1);
    expect(tab.payload).toBe(payload);
    expect(tab.uiState.toolbarActiveSection).toBe('general');
    expect(session.readPanelVisibility(tab)).toEqual({ graph: false, statistics: true });
    expect(session.readPanelVisibility(peer)).toEqual({ graph: true, statistics: true });
    expect(lifecycle.isCurrentOwnerDrawPublication(draw, tab)).toBe(true);
    session.markTabCoverageSaved([coverage], sessionRevision);
    expect(session.isTabUserModified(tab)).toBe(true);
    const results = version => type === 'survival'
      ? { stats: null, 'config.statsPanels': { summary: { version } } }
      : { 'config.stats.lastRunVersion': version };
    if (type === 'survival') {
      expect(session.publishDerivedTabPayload(pending, { stats: null })).toBe(false);
      expect(tab.payload).toBe(payload);
    }
    expect(session.publishDerivedTabPayload(pending, results(1))).toBe(true);

    peer.uiState = { toolbarActiveSection: 'format' };
    session.copyPanelVisibility(tab, peer);
    expect(peer.uiState).toEqual({ toolbarActiveSection: 'format',
      panelVisibility: { graph: false, statistics: true } });
    await window.Shared.undoManager.undo();
    expect(tab.uiState).toEqual({ toolbarActiveSection: 'general' });
    expect(session.readPanelVisibility(peer).graph).toBe(false);
    await window.Shared.undoManager.redo();
    expect(session.readPanelVisibility(tab).graph).toBe(false);
    const stale = session.captureDerivedPublicationOwner(tab);
    expect(session.commitTabPayload(tab, { ...tab.payload, data: [['X'], [2]] }, {
      origin: 'user', reason: 'edit-source'
    })).toBe(true);
    expect(lifecycle.isCurrentOwnerDrawPublication(draw, tab)).toBe(false);
    expect(session.publishDerivedTabPayload(stale, results(2))).toBe(false);
  });

  test('visibility intake normalizes both states, ignores truthy coercion and clears a stored preview', () => {
    const hidden = session.createTab({
      type: 'line', payload: { type: 'line', data: [['X', 'Y'], [1, 2]], config: {} },
      previewMarkup: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', previewSignature: 'p',
      previewMeta: { format: 'svg' }, uiState: { panelVisibility: { graph: false, statistics: true } }
    });
    expect(hidden).toMatchObject({ previewMarkup: null, previewSignature: null, previewMeta: null });
    expect(hidden.uiState).toEqual({ panelVisibility: { graph: false, statistics: true } });

    const coerced = session.createTab({
      type: 'line', payload: { type: 'line', data: [['X', 'Y'], [1, 2]], config: {} },
      uiState: { toolbarActiveSection: 'data', panelVisibility: { graph: 'false', statistics: 0 } }
    });
    expect(coerced.uiState).toEqual({ toolbarActiveSection: 'data' });
    expect(session.readPanelVisibility(coerced)).toEqual({ graph: true, statistics: true });

    const bothOn = session.createTab({
      type: 'line', payload: { type: 'line', data: [['X', 'Y'], [1, 2]], config: {} },
      uiState: { panelVisibility: { graph: true, statistics: true } }
    });
    expect(bothOn.uiState).toBeNull();
    expect(session.readPanelVisibility(bothOn)).toEqual({ graph: true, statistics: true });
  });

  test('visibility undo restores only its own field and hiding Graph clears the owner preview', async () => {
    require('../../js/shared/undo.js');
    require('../../js/shared/componentLifecycle.js');
    const tab = session.createTab({
      type: 'box', payload: { type: 'box', data: [['X'], [1]], config: {} },
      previewMarkup: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', previewSignature: 'sig',
      previewMeta: { format: 'svg' }, uiState: { toolbarActiveSection: 'general' }
    });
    session.workspaceState.tabs.push(tab);
    session.workspaceState.activeTabId = tab.id;
    const root = document.createElement('section');
    root.dataset.workspaceTabId = tab.id;
    document.body.replaceChildren(root);
    window.Shared.workspaceTabs = { getMountedRoot: owner => owner === tab ? root : null };
    const workRevision = session.getComponentWorkRevision(tab);

    expect(session.setPanelVisibility(tab, 'graph', false)).toBe(true);
    expect(session.getComponentWorkRevision(tab)).toBe(workRevision);
    expect(tab).toMatchObject({ previewMarkup: null, previewSignature: null, previewMeta: null });
    tab.uiState = { ...tab.uiState, toolbarActiveSection: 'format' };

    const lockedRevision = tab.userRevision;
    root.hidden = true;
    expect(session.setPanelVisibility(tab, 'statistics', false)).toBe(false);
    expect(tab.userRevision).toBe(lockedRevision);
    root.hidden = false;

    await window.Shared.undoManager.undo();
    expect(session.readPanelVisibility(tab)).toEqual({ graph: true, statistics: true });
    expect(tab.uiState.toolbarActiveSection).toBe('format');
    expect(session.getComponentWorkRevision(tab)).toBe(workRevision);
    await window.Shared.undoManager.redo();
    expect(session.readPanelVisibility(tab)).toEqual({ graph: false, statistics: true });
    expect(tab.uiState.toolbarActiveSection).toBe('format');
    expect(tab.previewMarkup).toBeNull();
  });

  test('Histogram publishes the exact frequency revision only to its current owner',()=>{
    require('../../js/shared/dataTransforms.js');
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataViews.js');
    require('../../js/shared/histFrequencyModel.js');
    const Shared=window.Shared;
    const data=[['Values'],[1],[2],['']];
    const tab=session.createTab({title:'Histogram',type:'hist',payload:{type:'hist',data,config:{}}});
    session.workspaceState.tabs.push(tab);
    const manager=Shared.dataViews.createManager({componentKey:'hist',initialData:data});
    const peer=Shared.dataViews.createManager({componentKey:'hist',initialData:data});
    const table={manager};
    Shared.hot={...Shared.hot,getOwnedTable:owner=>owner===tab?table:null,getAttachedDataViewsManager:t=>t.manager};
    const operation={computationKey:'hist:frequency-table',sourceViewId:'raw',
      expectedSourceRevision:manager.getView('raw').revision,shareExclusions:false,
      transformSpec:{type:Shared.histFrequencyModel.HIST_FREQUENCY_TABLE_TRANSFORM,runtimeOnly:true},
      data:[['Bin center','Frequency (Count)'],[1,2]]};
    const receipt=session.captureDerivedPublicationOwner(tab);
    const publish=prepared=>session.publishDerivedTabPayload(receipt,{},{computedPublication:prepared});
    expect(publish(peer.prepareComputedPublication([operation]))).toBe(false);
    expect(publish(manager.prepareComputedPublication([{...operation,computationKey:'other'}]))).toBe(false);
    expect(publish(manager.prepareComputedPublication([{...operation,transformSpec:{type:'other',runtimeOnly:true}}]))).toBe(false);
    expect(manager.getViews()).toHaveLength(1);
    const prepared=manager.prepareComputedPublication([operation]);
    expect(publish(prepared)).toBe(true);
    expect(tab.payload.dataViews).toEqual(manager.serialize({includeData:true}));
    expect(tab.payload.dataViews.views[1]).toMatchObject({data:operation.data,sourceDataStale:false,
      sourceDatasetRevision:operation.expectedSourceRevision});
    expect(publish(prepared)).toBe(false);
    expect(peer.getViews()).toHaveLength(1);
    const stale=manager.prepareComputedPublication([{...operation,data:[['Bin center','Frequency (Count)'],[1,1]]}]);
    tab.userRevision=(tab.userRevision||0)+1;
    expect(publish(stale)).toBe(false);
    expect(manager.getView(tab.payload.dataViews.views[1].id).data).toEqual(operation.data);
    const current=session.captureDerivedPublicationOwner(tab);
    const retire=manager.prepareComputedPublication([{retire:true,sourceViewId:'raw',
      expectedSourceRevision:operation.expectedSourceRevision,computationKey:operation.computationKey,
      transformType:operation.transformSpec.type}]);
    expect(session.publishDerivedTabPayload(current,{},{computedPublication:retire})).toBe(true);
    expect(manager.getViews()).toHaveLength(1);
    expect(tab.payload.dataViews).toBeUndefined();
  });

  test.each(['scatter','line'])('guarded %s publication admits the complete prepared owner endpoint before observers',component=>{
    require('../../js/shared/dataTransforms.js');
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataViews.js');
    const Shared=window.Shared;
    const make=offset=>{
      const data=[['X','Y'],[1,2+offset],[2,4+offset],[3,6+offset]];
      const tab=session.createTab({title:component,type:component,payload:{type:component,data,config:{stats:{}}}});
      session.workspaceState.tabs.push(tab);
      const observer=jest.fn();
      const manager=Shared.dataViews.createManager({componentKey:component,initialData:data,onPresentationViewChanged:observer});
      return {tab,manager,table:{manager},observer};
    };
    const a=make(0),b=make(10),owners=[a,b];
    Shared.hot={...Shared.hot,getOwnedTable:tab=>owners.find(entry=>entry.tab===tab)?.table,
      getAttachedDataViewsManager:table=>table.manager};
    const operation=(owner,key,type,value,presentationOnly=false)=>({
      computationKey:component+':'+key,sourceViewId:'raw',expectedSourceRevision:owner.manager.getView('raw').revision,
      transformSpec:{type,runtimeOnly:true,...(presentationOnly?{presentationOnly:true}:
        {numericalVersion:Shared.dataViewPersistence.REGRESSION_RESIDUAL_VERSION})},
      data:[['Result'],[value]],activate:false,userMutation:false});
    const prediction=(owner,value)=>operation(owner,'predictions','xy-predictions',value,true);
    const diagnostics=(owner,value)=>[
      operation(owner,'residuals','residuals',value),
      ...(component==='scatter'?[operation(owner,'residual-qq','qq-residuals',value+1)]:[])
    ];
    const panel={resultsModel:{kind:'stats-panel',children:[]},reportModel:null};
    const fields={'config.stats.resultsModel':panel.resultsModel,'config.stats.reportModel':null,
      'config.stats.lastRunVersion':1,'config.stats.recomputeRequested':false,'config.stats.ordinaryFitArchive':null,
      ...(component==='scatter'?{'config.stats.contextVersion':1,'config.stats.contextSignature':'fit',
        'config.stats.precomputedStats':{},'config.stats.precomputedSignature':'settings','config.regression.summary':null}
        :{'config.stats.version':1,'config.stats.signature':'fit','config.stats.panelModel':panel,
          'config.stats.hasResults':true,'config.regression.seriesSummaries':[]})};
    const receipt=session.captureDerivedPublicationOwner(a.tab,{scope:'xy-fit'});
    const resultReceipt=session.captureDerivedPublicationOwner(a.tab,{scope:'xy-prediction'});
    const before=a.manager.serialize({includeData:true}),sibling=b.manager.serialize({includeData:true});
    const full=a.manager.prepareComputedPublication([...diagnostics(a,1),prediction(a,42)]);
    const peer=b.manager.prepareComputedPublication([...diagnostics(b,2),prediction(b,99)]);
    expect(full).toBeTruthy();
    expect(a.manager.serialize({includeData:true})).toEqual(before);
    expect(session.publishDerivedTabPayload(receipt,fields,{computedPublication:peer,resultReceipt})).toBe(false);
    expect(session.publishDerivedTabPayload(receipt,fields,{computedPublication:full})).toBe(false);
    expect(session.publishDerivedTabPayload(receipt,fields,{computedPublication:full,
      resultReceipt:session.captureDerivedPublicationOwner(b.tab,{scope:'xy-prediction'})})).toBe(false);
    expect(session.publishDerivedTabPayload(receipt,{'config.stats.lastRunVersion':1},
      {computedPublication:full,resultReceipt})).toBe(false);
    const incomplete=a.manager.prepareComputedPublication([prediction(a,42)]);
    expect(session.publishDerivedTabPayload(receipt,fields,{computedPublication:incomplete,resultReceipt})).toBe(false);
    expect(a.manager.serialize({includeData:true})).toEqual(before);
    expect(a.tab.payload.dataViews).toBeUndefined();
    const install=jest.fn(()=>{
      expect(a.tab.payload.dataViews).toEqual(a.manager.serialize({includeData:true}));
      expect(a.tab.payload.config.stats.lastRunVersion).toBe(1);
    });
    const project=jest.fn(()=>expect(install).toHaveBeenCalledTimes(1));
    expect(session.publishDerivedTabPayload(receipt,fields,{computedPublication:full,resultReceipt,
      installAcceptedOwner:install,projectAcceptedOwner:project})).toBe(true);
    expect(install).toHaveBeenCalledTimes(1);
    expect(project).toHaveBeenCalledTimes(1);
    expect(full.isCurrent()).toBe(false);
    const first=full.getResult(component+':predictions');
    expect(first.data).toEqual([['Result'],[42]]);
    expect(a.tab.payload.dataViews.views.filter(view=>view.computationKey)).toHaveLength(diagnostics(a,1).length+1);
    const ordinary=JSON.stringify(a.tab.payload.config);
    const reportOnly=a.manager.prepareComputedPublication([prediction(a,40)]);
    expect(session.publishDerivedTabPayload(resultReceipt,fields,{computedPublication:reportOnly})).toBe(false);
    expect(session.publishDerivedTabPayload(resultReceipt,{},{computedPublication:reportOnly})).toBe(true);
    expect(reportOnly.getResult(component+':predictions')).toBe(first);
    expect(first.data).toEqual([['Result'],[40]]);
    expect(JSON.stringify(a.tab.payload.config)).toBe(ordinary);
    expect(b.manager.serialize({includeData:true})).toEqual(sibling);
    expect(b.tab.payload.dataViews).toBeUndefined();
    const stale=a.manager.prepareComputedPublication([prediction(a,41)]);
    a.manager.applyTransform({type:'add',value:1},{activate:false,transformOptions:{headerRows:1,startCol:1}});
    expect(session.publishDerivedTabPayload(resultReceipt,{},{computedPublication:stale})).toBe(false);
    const drift=a.manager.prepareComputedPublication([prediction(a,43)]);
    expect(session.publishDerivedTabPayload(resultReceipt,{},{computedPublication:drift})).toBe(false);
    expect(first.data).toEqual([['Result'],[40]]);
    a.manager.invalidateComputedViews([component+':predictions']);
    expect(session.publishDerivedTabPayload(resultReceipt,{},{computedPublication:drift})).toBe(false);
    session.markTabUserModified(a.tab,'unclassified-owner-edit');
    expect(session.publishDerivedTabPayload(resultReceipt,{},{computedPublication:a.manager.prepareComputedPublication([prediction(a,44)])})).toBe(false);
    expect(a.tab.payload.dataViews.views.find(view=>view.id===first.id).data).toEqual([['Result'],[40]]);
    a.manager.destroy();b.manager.destroy();
  });

  test('XY fit authority survives explicit report-only edits but not scientific edits or owner replacement', () => {
    require('../../js/shared/regression.js');
    require('../../js/shared/undo.js');
    const before={predictionSettings:{enabled:true,targets:[{id:'p',direction:'forward',target:2}]}};
    const after={predictionSettings:{...before.predictionSettings,targets:[{id:'p',direction:'forward',target:3}]}};
    const make=type=>{
      const tab=session.createTab({title:type,type,payload:{type,data:[['X','Y'],[1,2]],config:{stats:before}}});
      session.workspaceState.tabs.push(tab);
      return tab;
    };
    const a=make('scatter'),b=make('scatter'),box=make('box');
    const commit=(tab,stats,extra={})=>session.commitTabPayload(tab,{...tab.payload,config:{...tab.payload.config,stats},...extra},{xyPredictionPreferences:true});
    const full=session.captureDerivedPublicationOwner(a);
    const fit=session.captureDerivedPublicationOwner(a,{scope:'xy-fit'});
    const prediction=session.captureDerivedPublicationOwner(a,{scope:'xy-prediction'});
    const sibling=session.captureDerivedPublicationOwner(b,{scope:'xy-fit'});
    expect(session.captureDerivedPublicationOwner(box,{scope:'xy-fit'})).toBeNull();
    expect(commit(box,after)).toBe(false);
    expect(commit(a,before)).toBe(false);
    expect(commit(a,after,{data:[['X','Y'],[1,3]]})).toBe(false);
    expect(commit(a,{...before,predictionExpanded:true,confidenceLevel:90})).toBe(false);
    expect(session.isDerivedPublicationCurrent(full)).toBe(true);
    expect(commit(a,{...before,predictionExpanded:true,predictionShowIdentities:true})).toBe(true);
    expect(session.isDerivedPublicationCurrent(full)).toBe(false);
    expect(session.isDerivedPublicationCurrent(fit)).toBe(true);
    expect(session.isDerivedPublicationCurrent(prediction)).toBe(true);
    expect(commit(a,after)).toBe(true);
    expect(session.isDerivedPublicationCurrent(prediction)).toBe(false);
    expect(a.userModified).toBe(true);
    expect(a.payload.config.stats).toEqual(after);
    expect(a.payloadDirty).toBe(false);
    expect(session.isDerivedPublicationCurrent(full)).toBe(false);
    expect(session.isDerivedPublicationCurrent(fit)).toBe(true);
    expect(session.isDerivedPublicationCurrent(sibling)).toBe(true);
    expect(commit(a,before)).toBe(true);
    expect(session.isDerivedPublicationCurrent(full)).toBe(false);
    expect(session.isDerivedPublicationCurrent(fit)).toBe(true);
    const fields={'config.stats.lastRunVersion':2};
    // A current receipt is necessary, but an incomplete fit is not publishable.
    expect(session.publishDerivedTabPayload(fit,fields)).toBe(false);
    expect(a.payload.config.stats.lastRunVersion).toBeUndefined();
    expect(b.payload.config.stats.lastRunVersion).toBeUndefined();
    session.markTabUserModified(a,'fit-settings-change');
    expect(session.isDerivedPublicationCurrent(fit)).toBe(false);
    expect(session.publishDerivedTabPayload(fit,fields)).toBe(false);
    const sourceFit=session.captureDerivedPublicationOwner(a,{scope:'xy-fit'});
    expect(commit(a,{predictionSettings:{...before.predictionSettings,includeUnknowns:true}})).toBe(true);
    expect(session.isDerivedPublicationCurrent(sourceFit)).toBe(false);
    const detached=session.captureDerivedPublicationOwner(a,{scope:'xy-fit'});
    const index=session.workspaceState.tabs.indexOf(a);
    session.workspaceState.tabs.splice(index,1,{...a});
    expect(session.isDerivedPublicationCurrent(detached)).toBe(false);
    expect(session.isDerivedPublicationCurrent(sibling)).toBe(true);
    session.workspaceState.documentGeneration+=1;
    expect(session.isDerivedPublicationCurrent(sibling)).toBe(false);
  });

  test.each(['line','scatter','box','heatmap','roc','venn'])('%s owner disposal permanently retires outstanding receipts even if the exact owner returns',type=>{
    const make=()=>{
      const tab=session.createTab({title:type,type,payload:{type,data:[['X','Y'],[1,2]],config:{}}});
      session.workspaceState.tabs.push(tab);
      return tab;
    };
    const owner=make(),peer=make();
    const scopes=['all',...(['line','scatter'].includes(type)?['xy-fit','xy-prediction']:[])];
    const capture=tab=>scopes.map(scope=>session.captureDerivedPublicationOwner(tab,{scope}));
    const receipts=capture(owner),siblings=capture(peer);
    const payload=owner.payload,revision=owner.userRevision,document=session.workspaceState.documentGeneration;
    expect(receipts.every(session.isDerivedPublicationCurrent)).toBe(true);
    session.disposeWorkspaceTabResources(owner,{reason:'graph-selection-reset'});
    expect(receipts.every(receipt=>!session.isDerivedPublicationCurrent(receipt))).toBe(true);
    expect(capture(owner)).toEqual(scopes.map(()=>null));
    session.workspaceState.tabs.splice(session.workspaceState.tabs.indexOf(owner),1);
    expect(session.restoreDerivedPublicationOwner(owner)).toBe(false);
    session.workspaceState.tabs.push(owner);
    expect(receipts.every(receipt=>!session.isDerivedPublicationCurrent(receipt))).toBe(true);
    expect(capture(owner)).toEqual(scopes.map(()=>null));
    expect(session.restoreDerivedPublicationOwner(owner)).toBe(true);
    expect(receipts.every(receipt=>!session.isDerivedPublicationCurrent(receipt))).toBe(true);
    expect(capture(owner).every(session.isDerivedPublicationCurrent)).toBe(true);
    expect(siblings.every(session.isDerivedPublicationCurrent)).toBe(true);
    expect(owner.payload).toBe(payload);
    expect(owner.userRevision).toBe(revision);
    expect(session.workspaceState.documentGeneration).toBe(document);
  });

  test.each(['line','scatter'])('%s ready analysis context belongs to the accepted draw and never replaces a calculated result',component=>{
    require('../../js/shared/componentLifecycle.js');
    require('../../js/shared/dataViewPersistence.js');
    const Shared=window.Shared, lifecycle=Shared.componentLifecycle;
    lifecycle.statsCalculation.register(component,{buttonId:'calculate',run:()=>false});
    const data=[['X','Y'],[1,2],[2,4]];
    const tab=session.createTab({title:component,type:component,payload:{type:component,data,config:{stats:{lastRunVersion:0}}}});
    session.workspaceState.tabs.push(tab);
    session.workspaceState.activeTabId=tab.id;
    const manager={getView:()=>({data})};
    Shared.hot={...Shared.hot,getOwnedTable:owner=>owner===tab?{manager}:null,getAttachedDataViewsManager:table=>table.manager};
    const ready={signature:'ready-source-context',version:1,lastRunVersion:0};
    const publish=(receipt,state=ready)=>lifecycle.statsCalculation.publishXYReadyContext(component,tab,receipt,state);
    const obsolete=lifecycle.beginOwnerDrawPublication(component,tab.id);
    const current=lifecycle.beginOwnerDrawPublication(component,tab.id);
    expect(publish(obsolete)).toBe(false);
    expect(publish(current,{...ready,computationPending:true})).toBe(false);
    expect(publish(current,{...ready,restorePending:true})).toBe(false);
    manager.getView=()=>({data:[['X','Y'],[1,999]]});
    expect(publish(current)).toBe(false);
    manager.getView=()=>({data});
    expect(publish(current)).toBe(true);
    const signatureKey=component==='line'?'signature':'contextSignature';
    const versionKey=component==='line'?'version':'contextVersion';
    expect(tab.payload.config.stats).toEqual({lastRunVersion:0,[signatureKey]:ready.signature,[versionKey]:1});
    expect(tab.payload.data).toEqual(data);
    const peer=session.createTab({title:'peer',type:component,payload:{type:component,data,config:{stats:{lastRunVersion:0}}}});
    session.workspaceState.tabs.push(peer);
    session.workspaceState.activeTabId=peer.id;
    expect(publish(current,{...ready,version:2})).toBe(false);
    expect(peer.payload.config.stats).toEqual({lastRunVersion:0});
    session.workspaceState.activeTabId=tab.id;
    session.assignTabPayload(tab,{...tab.payload,config:{stats:{lastRunVersion:1,[signatureKey]:'calculated',[versionKey]:1}}},{reason:'calculated-fixture'});
    expect(publish(lifecycle.beginOwnerDrawPublication(component,tab.id))).toBe(false);
    expect(tab.payload.config.stats[signatureKey]).toBe('calculated');
  });

  test.each(['line','scatter'])('%s overlay edit preserves both scientific receipt scopes and rejects unrelated edits',component=>{
    require('../../js/shared/regression.js');
    require('../../js/shared/undo.js');
    const Shared=window.Shared, overlay=Shared.regressionTools.xyOverlay;
    const state=overlay.read(component,{});
    const before={...overlay.serialize(component,state),regression:{confidenceLevel:95}};
    const tab=session.createTab({title:component,type:component,payload:{type:component,data:[['X','Y'],[1,2]],config:before}});
    session.workspaceState.tabs.push(tab);
    const next=overlay.edit(component,state,overlay.keys(component)[0],true);
    const config={...before,...overlay.serialize(component,next)};
    const fit=session.captureDerivedPublicationOwner(tab,{scope:'xy-fit'});
    const report=session.captureDerivedPublicationOwner(tab,{scope:'xy-prediction'});
    const commit=(nextConfig,extra={})=>session.commitTabPayload(tab,{...tab.payload,config:nextConfig,...extra},{xyOverlayPreferences:true});
    expect(commit({...config,regression:{confidenceLevel:90}})).toBe(false);
    expect(commit(config,{data:[['X','Y'],[1,3]]})).toBe(false);
    expect(commit(config)).toBe(true);
    expect(session.isDerivedPublicationCurrent(fit)).toBe(true);
    expect(session.isDerivedPublicationCurrent(report)).toBe(true);
    expect(tab.payload.config).toEqual(config);
    expect(commit(before)).toBe(true);
    expect(session.isDerivedPublicationCurrent(fit)).toBe(true);
    expect(session.isDerivedPublicationCurrent(report)).toBe(true);
  });

  test.each(['line','scatter'])('%s accepted ordinary legend layout does not invalidate scientific publication authority',component=>{
    require('../../js/shared/regression.js');
    require('../../js/shared/undo.js');
    const data=[['X','Y'],[1,2]];
    const tab=session.createTab({title:component,type:component,payload:{type:component,data,config:{stats:{lastRunVersion:0}}}});
    session.workspaceState.tabs.push(tab);
    const full=session.captureDerivedPublicationOwner(tab);
    const fit=session.captureDerivedPublicationOwner(tab,{scope:'xy-fit'});
    const report=session.captureDerivedPublicationOwner(tab,{scope:'xy-prediction'});
    const before=tab.payload;
    const config={...before.config,legendLayout:{sampleWidthPx:32}};
    expect(session.commitTabPayload(tab,{...before,config},{origin:'user',reason:component+'-legend-layout'})).toBe(true);
    expect(tab.payload.config).toEqual(config);
    expect(tab.payload.data).toEqual(data);
    expect(session.isDerivedPublicationCurrent(full)).toBe(false);
    expect(session.isDerivedPublicationCurrent(fit)).toBe(true);
    expect(session.isDerivedPublicationCurrent(report)).toBe(true);
  });

  test.each(['line','scatter'])('%s compound owner mutations separate document, fit and report authority',component=>{
    require('../../js/shared/regression.js');
    require('../../js/shared/undo.js');
    const section=component==='line'?'regression':'stats';
    const make=()=>{
      const tab=session.createTab({title:component,type:component,payload:{type:component,
        data:[['X','Y'],[1,2],[2,4]],config:{[section]:{predictionSettings:{enabled:true,
          targets:[{id:'p',direction:'forward',target:2}]},confidenceLevel:95}}}});
      session.workspaceState.tabs.push(tab);
      return tab;
    };
    const owner=make(),peer=make();
    const receipt=(scope,tab=owner)=>session.captureDerivedPublicationOwner(tab,{scope});
    const current=session.isDerivedPublicationCurrent;
    const initial=owner.payload,fit=receipt('xy-fit'),report=receipt('xy-prediction'),full=receipt('all');
    const sibling=receipt('xy-fit',peer);
    const commit=payload=>session.commitTabPayload(owner,payload,{origin:'user',reason:'compound-owner-command'});
    const appearance={...initial,config:{...initial.config,dotSize:7,fontSize:12,
      legendLayout:{sampleWidthPx:36},axis:{strokeWidth:2},axisPresentation2d:{showFrame:true}},
      meta:{graphSizing:{width:400},statsReporting:{pValueScientific:true}}};
    expect(commit(appearance)).toBe(true);
    expect(current(full)).toBe(false);
    expect(current(fit)).toBe(true);
    expect(current(report)).toBe(true);
    expect(commit(appearance)).toBe(false);
    session.markTabUserModified(owner,'layout-only',{affectsPayload:false,captureCanonical:false});
    expect(current(fit)).toBe(true);
    expect(current(report)).toBe(true);
    const request={...appearance,config:{...appearance.config,fontSize:14,[section]:{
      ...appearance.config[section],predictionSettings:{enabled:true,targets:[{id:'p',direction:'forward',target:3}]}}}};
    expect(commit(request)).toBe(true);
    expect(current(fit)).toBe(true);
    expect(current(report)).toBe(false);
    const report2=receipt('xy-prediction');
    expect(commit(appearance)).toBe(true);
    expect(current(report2)).toBe(false);
    expect(current(report)).toBe(false);
    const report3=receipt('xy-prediction');
    const mixed={...appearance,config:{...appearance.config,dotSize:9,[section]:{...appearance.config[section],confidenceLevel:90}}};
    expect(commit(mixed)).toBe(true);
    expect(current(fit)).toBe(false);
    expect(current(report3)).toBe(false);
    expect(commit(appearance)).toBe(true);
    expect(current(fit)).toBe(false);
    const fit2=receipt('xy-fit');
    expect(commit({...appearance,data:[['X','Y'],[1,3],[2,4]]})).toBe(true);
    expect(current(fit2)).toBe(false);
    expect(current(sibling)).toBe(true);
    const fit3=receipt('xy-fit');
    expect(commit({...owner.payload,config:{...owner.payload.config,unclassifiedSetting:true}})).toBe(true);
    expect(current(fit3)).toBe(false);
    const retired=receipt('xy-fit');
    session.workspaceState.tabs.splice(session.workspaceState.tabs.indexOf(owner),1);
    expect(current(retired)).toBe(false);
    expect(current(sibling)).toBe(true);
  });

  test('refuses to overwrite a populated payload with null when reason is recovery-interval', () => {
    const tab = createTabWithPayload();
    const beforeData = tab.payload.data;
    const beforeSig = tab.payloadSignature;

    const changed = session.assignTabPayload(tab, null, { reason: 'recovery-interval' });

    expect(changed).toBe(false);
    expect(tab.payload?.data).toBe(beforeData);
    expect(tab.payloadSignature).toBe(beforeSig);
  });

  test('refuses to overwrite a populated payload with null when reason is archive-save', () => {
    const tab = createTabWithPayload();
    const before = tab.payload;
    session.assignTabPayload(tab, null, { reason: 'archive-save' });
    expect(tab.payload).toBe(before);
  });

  test('allows null overwrite when reason is graph-selection-reset (user picks a new graph type)', () => {
    const tab = createTabWithPayload();
    const changed = session.assignTabPayload(tab, null, { reason: 'graph-selection-reset' });
    expect(changed).toBe(true);
    expect(tab.payload).toBeNull();
  });

  test('allows null overwrite when meta.allowClear is true', () => {
    const tab = createTabWithPayload();
    session.assignTabPayload(tab, null, { reason: 'something-else', allowClear: true });
    expect(tab.payload).toBeNull();
  });

  test('allows null overwrite when there was no prior payload', () => {
    const tab = session.createTab({ title: 'Empty', type: 'box', payload: null });
    session.workspaceState.tabs.push(tab);
    const changed = session.assignTabPayload(tab, null, { reason: 'recovery-interval' });
    // No change because previous was null and new is null — but the call itself is
    // not refused. The guard only fires when there's something to protect.
    expect(changed).toBe(false);
    expect(tab.payload).toBeNull();
  });

  test('a real payload always replaces the prior payload', () => {
    const tab = createTabWithPayload();
    const next = { type: 'box', data: [['A'], [42]], config: { foo: 'bar' } };
    const changed = session.assignTabPayload(tab, next, { reason: 'recovery-interval' });
    expect(changed).toBe(true);
    expect(tab.payload.data).toEqual([['A'], [42]]);
  });

  test('every component clears a stale preview when its assigned payload is not renderable', () => {
    const componentTypes = ['venn', 'box', 'scatter', 'pca', 'line', 'heatmap', 'surface', 'roc', 'survival', 'hist', 'pie'];
    window.Main.components = { registry: {} };
    window.Main.previews = { clearTabPreview: jest.fn(tab => {
      tab.previewMarkup = null;
      tab.previewSignature = null;
      tab.previewMeta = null;
      return true;
    }) };
    componentTypes.forEach(type => {
      window.Main.components.registry[type] = { hasRenderablePayload: jest.fn(() => false) };
      const tab = session.createTab({
        title: type,
        type,
        payload: { type, data: [['old'], [1]] },
        previewMarkup: '<svg></svg>',
        previewSignature: 'old',
        previewMeta: { format: 'svg' }
      });
      session.workspaceState.tabs.push(tab);
      session.assignTabPayload(tab, { type, data: [[''], ['']] }, { reason: 'user-cleared-data' });
      expect(tab.previewMarkup).toBeNull();
      expect(tab.previewSignature).toBeNull();
      expect(tab.previewMeta).toBeNull();
      expect(tab.previewSuppressedSignature).toBe(tab.payloadSignature);
    });
    expect(window.Main.previews.clearTabPreview).toHaveBeenCalledTimes(componentTypes.length);
  });

});
