'use strict';

const { createPayloadTabForSession, registerSessionAssignTabPayloadFixture } = require('../../test-support/sessionAssignTabPayloadTestSetup');

describe('session.assignTabPayload: dirty state', () => {

  let session;

  registerSessionAssignTabPayloadFixture(value => { session = value; });

  const createTabWithPayload = () => createPayloadTabForSession(session);

  test('blank owner bootstrap installs one detached canonical endpoint without a second user edit', () => {
    const owner = session.createTab({ type: 'box' });
    const peer = createTabWithPayload();
    session.workspaceState.tabs.push(owner);
    session.workspaceState.activeTabId = owner.id;
    const source = { type: 'box', data: [['A', 'B'], ['', '']], config: { flipAxes: false } };
    const layout = { version: 1, svgBox: { dataset: { graphWidthPx: '300' } } };
    const getPayload = jest.fn(() => source);
    window.Main.components = { registry: { box: { getPayload } } };
    window.Shared.componentLayout = { captureStateFor: jest.fn(() => layout) };
    const peerBefore = JSON.stringify(peer);
    const revision = owner.userRevision;
    const documentRevision = session.workspaceState.sessionRevision;
    expect(session.initializeCanonicalWorkspace(owner)).toBe(true);
    expect(getPayload).toHaveBeenCalledWith(expect.objectContaining({ tab: owner, tabId: owner.id, origin: 'lifecycle' }));
    expect(owner.payload).toEqual(source);
    expect(owner.payload).not.toBe(source);
    expect(owner.layoutState).toEqual(layout);
    expect(owner.layoutState).not.toBe(layout);
    expect(owner.payloadSignature).toBe(session.serializePayloadSignature(owner.payload));
    expect(owner.layoutSignature).toBe(session.serializePayloadSignature(owner.layoutState));
    expect(owner.userRevision).toBe(revision);
    expect(session.workspaceState.sessionRevision).toBe(documentRevision);
    expect(JSON.stringify(peer)).toBe(peerBefore);
    expect(session.initializeCanonicalWorkspace(owner)).toBe(true);
    expect(getPayload).toHaveBeenCalledTimes(1);
    expect(session.initializeCanonicalWorkspace(peer)).toBe(false);
    expect(session.initializeCanonicalWorkspace({ ...owner })).toBe(false);
  });

  test('bootstrap keeps a payload established by hydration and captures only its missing layout', () => {
    const owner = createTabWithPayload();
    session.workspaceState.activeTabId = owner.id;
    const payload = owner.payload;
    const signature = owner.payloadSignature;
    const revision = owner.userRevision;
    const documentRevision = session.workspaceState.sessionRevision;
    const getPayload = jest.fn();
    window.Main.components = { registry: { box: { getPayload } } };
    const layout = { version: 1, svgBox: { dataset: { graphWidthPx: '300' } } };
    window.Shared.componentLayout = { captureStateFor: jest.fn(() => layout) };
    expect(session.initializeCanonicalWorkspace(owner)).toBe(true);
    expect(getPayload).not.toHaveBeenCalled();
    expect(owner.payload).toBe(payload);
    expect(owner.payloadSignature).toBe(signature);
    expect(owner.layoutState).toEqual(layout);
    expect(owner.userRevision).toBe(revision);
    expect(session.workspaceState.sessionRevision).toBe(documentRevision);
  });

  test('blank owner bootstrap refuses unavailable or foreign canonical endpoints', () => {
    const owner = session.createTab({ type: 'box' });
    session.workspaceState.tabs.push(owner);
    session.workspaceState.activeTabId = owner.id;
    const getPayload = jest.fn(() => ({ type: 'line', config: {}, data: [] }));
    window.Main.components = { registry: { box: { getPayload } } };
    window.Shared.componentLayout = { captureStateFor: jest.fn(() => null) };
    const before = JSON.stringify(owner);
    expect(session.initializeCanonicalWorkspace(owner)).toBe(false);
    expect(JSON.stringify(owner)).toBe(before);
    getPayload.mockReturnValue({ type: 'box', config: {}, data: [] });
    expect(session.initializeCanonicalWorkspace(owner)).toBe(false);
    expect(JSON.stringify(owner)).toBe(before);
  });

  test('prepared presentation atomically publishes detached settings and layout with one user revision', () => {
    const owner = createTabWithPayload();
    const peer = createTabWithPayload();
    session.workspaceState.activeTabId = owner.id;
    const data = owner.payload.data;
    const before = JSON.stringify(owner);
    const peerBefore = JSON.stringify(peer);
    const revision = owner.userRevision;
    const sessionRevision = session.workspaceState.sessionRevision;
    const next = { ...owner.payload, config: { flipAxes: true, axis: { x: 2 } } };
    const layout = { graphWidth: 375.25, graphHeight: 220.5 };
    const receipt = session.prepareTabPresentation(owner, next, { presentationLayout: layout, reason: 'orientation-test' });
    expect(receipt).not.toBeNull();
    expect(JSON.stringify(owner)).toBe(before);
    expect(session.workspaceState.sessionRevision).toBe(sessionRevision);
    next.config.axis.x = 999;
    layout.graphWidth = 999;
    expect(session.publishTabPresentation({ ...receipt })).toBe(false);
    expect(JSON.stringify(owner)).toBe(before);
    const project = jest.fn(() => {
      expect(owner.payload.config).toEqual({ flipAxes: true, axis: { x: 2 } });
      expect(owner.layoutState).toEqual({ graphWidth: 375.25, graphHeight: 220.5 });
      expect(owner.userRevision).toBe(revision);
    });
    expect(session.publishTabPresentation(receipt, project)).toBe(true);
    expect(project).toHaveBeenCalledTimes(1);
    expect(owner.payload.data).toBe(data);
    expect(owner.userRevision).toBe(revision + 1);
    expect(session.workspaceState.sessionRevision).toBe(sessionRevision + 1);
    expect(JSON.stringify(peer)).toBe(peerBefore);
    expect(session.publishTabPresentation(receipt)).toBe(false);
  });

  test.each(['accepted', 'unrelated revision', 'unrelated payload', 'replacement attempt'])('prepared draw presentation proof: %s', outcome => {
    const owner = createTabWithPayload();
    session.workspaceState.activeTabId = owner.id;
    const draw = { tab: owner };
    const currentDraw = jest.fn(candidate => candidate === draw);
    window.Shared.componentLifecycle = { isCurrentOwnerDrawPublication: currentDraw };
    const next = { ...owner.payload, config: { flipAxes: true } };
    expect(session.prepareTabPresentation(owner, next, { drawPublication: { ...draw } })).toBeNull();
    const receipt = session.prepareTabPresentation(owner, next, { drawPublication: draw });
    expect(receipt).not.toBeNull();
    expect(session.consumeDrawPresentation(receipt, draw)).toBe(false);
    if(outcome === 'replacement attempt') {
      currentDraw.mockReturnValue(false);
      expect(session.publishTabPresentation(receipt)).toBe(false);
      return;
    }
    expect(session.publishTabPresentation(receipt)).toBe(true);
    expect(session.consumeDrawPresentation(receipt, { ...draw })).toBe(false);
    expect(session.consumeDrawPresentation({ ...receipt }, draw)).toBe(false);
    if(outcome === 'unrelated revision') session.markTabUserModified(owner, 'later-edit', { origin: 'user', captureCanonical: false });
    if(outcome === 'unrelated payload') session.assignTabPayload(owner, { ...owner.payload, config: { flipAxes: true, extra: 1 } });
    expect(session.consumeDrawPresentation(receipt, draw)).toBe(outcome === 'accepted');
    expect(session.consumeDrawPresentation(receipt, draw)).toBe(false);
  });

  test.each(['peer activation', 'document replacement', 'owner replacement', 'payload revision', 'layout revision', 'source revision'])('prepared presentation refuses stale %s', invalidation => {
    const owner = createTabWithPayload();
    const peer = createTabWithPayload();
    session.workspaceState.activeTabId = owner.id;
    const receipt = session.prepareTabPresentation(owner, { ...owner.payload, config: { flipAxes: true } });
    expect(receipt).not.toBeNull();
    if (invalidation === 'peer activation') session.workspaceState.activeTabId = peer.id;
    if (invalidation === 'document replacement') session.workspaceState.documentGeneration++;
    if (invalidation === 'owner replacement') session.workspaceState.tabs[session.workspaceState.tabs.indexOf(owner)] = { ...owner };
    if (invalidation === 'payload revision') session.updateTabPayload(owner, payload => ({ ...payload, config: { other: true } }), { origin: 'lifecycle' });
    if (invalidation === 'layout revision') session.commitTabLayout(owner, { graphWidth: 480 });
    if (invalidation === 'source revision') session.markTabUserModified(owner, 'source-edit', { origin: 'user', captureCanonical: false });
    const before = JSON.stringify(owner);
    const revision = session.workspaceState.sessionRevision;
    const project = jest.fn();
    expect(session.canPublishTabPresentation(receipt)).toBe(false);
    expect(session.publishTabPresentation(receipt, project)).toBe(false);
    expect(project).not.toHaveBeenCalled();
    expect(JSON.stringify(owner)).toBe(before);
    expect(session.workspaceState.sessionRevision).toBe(revision);
  });

  test('prepared presentation rejects source edits, invalid layout and circular config before publication', () => {
    const owner = createTabWithPayload();
    session.workspaceState.activeTabId = owner.id;
    const before = JSON.stringify(owner);
    const circular = { flipAxes: true };
    circular.self = circular;
    expect(session.prepareTabPresentation(owner, { ...owner.payload, data: [['different']], config: { flipAxes: true } })).toBeNull();
    expect(session.prepareTabPresentation(owner, { ...owner.payload, config: circular })).toBeNull();
    expect(session.prepareTabPresentation(owner, { ...owner.payload, config: { flipAxes: true } }, { presentationLayout: [] })).toBeNull();
    expect(JSON.stringify(owner)).toBe(before);
  });

  test('derived publication preserves user edits and rejects stale or replaced owners', () => {
    const first = createTabWithPayload();
    const sibling = createTabWithPayload();
    const receipt = session.captureDerivedPublicationOwner(first);
    const revision = first.userRevision;
    const sessionRevision = session.workspaceState.sessionRevision;
    session.workspaceState.activeTabId = sibling.id;
    const value = { rows: [1, 2] };
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': value})).toBe(true);
    value.rows.push(3);
    expect(first.payload.config.stats.deferredModel.rows).toEqual([1, 2]);
    expect(sibling.payload.config.stats).toBeUndefined();
    expect(first.userRevision).toBe(revision);
    expect(first.userModified).toBe(false);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(session.workspaceState.sessionRevision).toBeGreaterThan(sessionRevision);
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.test': 'parametric'})).toBe(false);
    const unchangedRevision = session.workspaceState.sessionRevision;
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': {rows:[1,2]}})).toBe(false);
    expect(session.workspaceState.sessionRevision).toBe(unchangedRevision);
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': null,
      'config.stats.test': 'parametric'})).toBe(false);
    expect(first.payload.config.stats.deferredModel.rows).toEqual([1,2]);
    session.markTabUserModified(first, 'actual-edit', {origin:'user',captureCanonical:false});
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': null})).toBe(false);
    const updated = session.captureDerivedPublicationOwner(first);
    const dirtyRevision = first.userRevision;
    expect(session.publishDerivedTabPayload(updated, {'config.stats.deferredModel': null})).toBe(true);
    expect(first.userRevision).toBe(dirtyRevision);
    expect(first.payloadDirty).toBe(true);
    expect(first.userModified).toBe(true);
    expect(first.lastUserModifiedReason).toBe('actual-edit');
    const index = session.workspaceState.tabs.indexOf(first);
    session.workspaceState.tabs[index] = {...first};
    expect(session.publishDerivedTabPayload(updated, {'config.stats.deferredModel': value})).toBe(false);
  });

  test('Venn derived result invalidation preserves unrelated owner controls and rejects obsolete receipts', () => {
    const analysis = { goResult: [{ term_name: 'term' }], goFormatted: ['A'], goOrganism: 'hsapiens',
      goPerformed: true, stringSvg: '<svg/>', stringEnrichment: [], stringPerformed: true,
      regionSelectValue: 'AB', activeResultsTab: 'string', stringOverlay: { color: '#123456' },
      totalGenes: '1000', lastSignificance: { p: 0.01 } };
    const owner = session.createTab({ type: 'venn', payload: { type: 'venn', data: {}, analysis } });
    const peer = session.createTab({ type: 'venn', payload: { type: 'venn', data: {}, analysis } });
    session.workspaceState.tabs.push(owner, peer);
    session.workspaceState.activeTabId = owner.id;
    const peerBefore = JSON.stringify(peer);
    const revision = owner.userRevision;
    const receipt = session.captureDerivedPublicationOwner(owner);
    const fields = { 'analysis.goResult': null, 'analysis.goFormatted': [], 'analysis.goOrganism': '',
      'analysis.goPerformed': false, 'analysis.stringSvg': '', 'analysis.stringEnrichment': null, 'analysis.stringPerformed': false };
    for(const field of ['regionSelectValue', 'activeResultsTab', 'stringOverlay', 'totalGenes', 'lastSignificance']) {
      expect(session.publishDerivedTabPayload(receipt, { ...fields, ['analysis.' + field]: null })).toBe(false);
    }
    expect(session.publishDerivedTabPayload(receipt, fields)).toBe(true);
    expect(owner.payload.analysis).toEqual({ ...analysis, goResult: null, goFormatted: [], goOrganism: '',
      goPerformed: false, stringSvg: '', stringEnrichment: null, stringPerformed: false });
    expect(owner.userRevision).toBe(revision);
    expect(JSON.stringify(peer)).toBe(peerBefore);
    expect(session.publishDerivedTabPayload(receipt, fields, { acceptUnchanged: true })).toBe(true);
    session.markTabUserModified(owner, 'actual-edit', { origin: 'user', captureCanonical: false });
    expect(owner.userRevision).toBe(revision + 1);
    expect(session.publishDerivedTabPayload(receipt, { 'analysis.goResult': [] })).toBe(false);
    const current = session.captureDerivedPublicationOwner(owner);
    session.workspaceState.tabs[session.workspaceState.tabs.indexOf(owner)] = { ...owner };
    expect(session.publishDerivedTabPayload(current, { 'analysis.goResult': [] })).toBe(false);
  });

  test('materialized Box results publish atomically, idempotently and only to their owner', () => {
    const owner = createTabWithPayload();
    const sibling = createTabWithPayload();
    const receipt = session.captureDerivedPublicationOwner(owner);
    session.workspaceState.activeTabId = sibling.id;
    const revision = owner.userRevision;
    const siblingPayload = JSON.stringify(sibling.payload);
    const fields = {
      'config.stats.resultsModel': { kind: 'stats-panel', children: [] },
      'config.stats.reportModel': { kind: 'stats-report' },
      'config.stats.report': { method: 'test' },
      'config.stats.assumptions': { varianceConcern: false },
      'config.stats.annotationModel': { pairs: [] },
      'config.stats.tableModel': { tables: [] },
      'config.stats.rowRandomMethodStale': false,
      'config.stats.lastRunVersion': 2,
      'config.stats.contextSignature': 'current-inputs',
      'config.stats.deferredModel': null,
      'config.stats.deferredContextSignature': null,
      'config.stats.deferredContextVersion': 0,
      'config.stats.deferredAutoShowSignificance': false
    };
    expect(session.publishDerivedTabPayload(receipt, { 'config.showSignificanceBars': true })).toBe(false);
    expect(session.publishDerivedTabPayload(receipt, { ...fields, 'config.showSignificanceBars': false })).toBe(false);
    const before = session.workspaceState.sessionRevision;
    expect(session.publishDerivedTabPayload(receipt, { ...fields, 'config.showSignificanceBars': true })).toBe(true);
    expect(owner.payload.config.stats).toMatchObject({
      lastRunVersion: 2, contextSignature: 'current-inputs', deferredModel: null,
      resultsModel: fields['config.stats.resultsModel'], reportModel: fields['config.stats.reportModel']
    });
    expect(owner.payload.config.showSignificanceBars).toBe(true);
    expect(owner.userRevision).toBe(revision);
    expect(session.workspaceState.sessionRevision).toBe(before + 1);
    expect(JSON.stringify(sibling.payload)).toBe(siblingPayload);
    expect(session.publishDerivedTabPayload(receipt, fields, { acceptUnchanged: true })).toBe(true);
    expect(session.workspaceState.sessionRevision).toBe(before + 1);
    owner.prismBinding = { graphId: 'native-graph' };
    expect(session.publishDerivedTabPayload(receipt, { ...fields, 'config.showSignificanceBars': true })).toBe(false);
    session.markTabUserModified(owner, 'source-edit', { origin: 'user', captureCanonical: false });
    expect(session.publishDerivedTabPayload(receipt, fields, { acceptUnchanged: true })).toBe(false);
  });

  test('ROC publishes its complete signed curve-estimate bundle only to the current owner', () => {
    const make = () => {
      const tab = session.createTab({ type: 'roc', title: 'ROC', payload: {
        type: 'roc', data: [['Label', 'Score'], [0, 1], [1, 3]], stats: {}
      }});
      session.workspaceState.tabs.push(tab);
      return tab;
    };
    const owner = make(), sibling = make();
    session.workspaceState.activeTabId = sibling.id;
    const receipt = session.captureDerivedPublicationOwner(owner);
    const siblingBefore = JSON.stringify(sibling.payload);
    const fields = {
      'stats.compareResult': null,
      'stats.analysisSignature': 'current-inputs',
      'stats.statsPanelSignature': 'current-inputs',
      'stats.resultsModel': { kind: 'stats-panel', children: [] },
      'stats.reportModel': { kind: 'stats-report' },
      'stats.singleCurveInference': null,
      'stats.curveEstimates': { version: 2, signature: 'current-inputs', curves: [{ auc: 1 }] }
    };
    expect(session.publishDerivedTabPayload(receipt, fields, { renderEquivalent: true })).toBe(true);
    expect(owner.payload.stats.curveEstimates).toEqual(fields['stats.curveEstimates']);
    expect(owner.payload.stats.resultsModel).toEqual(fields['stats.resultsModel']);
    expect(owner.payload.stats.analysisSignature).toBe('current-inputs');
    expect(owner.userRevision).toBe(receipt.revision);
    expect(JSON.stringify(sibling.payload)).toBe(siblingBefore);
    expect(session.publishDerivedTabPayload(receipt, { ...fields, 'stats.intervalSettings': {} })).toBe(false);
    session.markTabUserModified(owner, 'roc-data-edit', { origin: 'user', captureCanonical: false });
    expect(session.publishDerivedTabPayload(receipt, { 'stats.curveEstimates': null })).toBe(false);
    expect(owner.payload.stats.curveEstimates).toEqual(fields['stats.curveEstimates']);
  });

  test('Heatmap publishes its report and computed output only through the current owner and source', () => {
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataViews.js');
    const { dataViews, dataViewPersistence } = window.Shared;
    const make = value => {
      const data = [['Row','A','B'],['x',value,2],['y',3,4]];
      const manager = dataViews.createManager({componentKey:'heatmap',initialData:data});
      const table = {manager};
      const tab = session.createTab({type:'heatmap',title:'Heatmap',payload:{
        type:'heatmap',data,config:{view:'corr-columns',method:'pearson',useAbsolute:false},
        exclusions:{rows:[],cols:[],cells:[]},filters:{version:1,columns:{}}
      }});
      session.workspaceState.tabs.push(tab);
      return {tab,table,manager};
    };
    const first = make(1), peer = make(9);
    window.Shared.hot = {
      getOwnedTable: tab => tab === first.tab ? first.table : tab === peer.tab ? peer.table : null,
      getAttachedDataViewsManager: table => table.manager
    };
    try {
      session.workspaceState.activeTabId = peer.tab.id;
      const receipt = session.captureDerivedPublicationOwner(first.tab);
      const source = {manager:first.manager,viewId:'raw',revision:first.manager.getView('raw').revision};
      const output = first.manager.publishComputedView({
        computationKey:'heatmap:correlation-matrix',sourceViewId:'raw',expectedSourceRevision:source.revision,
        data:[['Column','A','B'],['A',1,1],['B',1,1]],
        transformSpec:{type:'heatmapCorrelationMatrix',axis:'columns',method:'pearson',useAbsolute:false,
          numericalVersion:dataViewPersistence.HEATMAP_NUMERICAL_VERSION},shareExclusions:false
      });
      expect(output).toBeTruthy();
      const report = {resultsModel:{kind:'stats-panel'},reportModel:{kind:'stats-report'}};
      const fields = {stats:{type:'correlation',statsPanelModel:report},
        'config.statsPanelModel':report,renderModelCache:{version:7,model:{type:'correlation'}}};
      const beforePeer = JSON.stringify(peer.tab.payload), beforeOwner = JSON.stringify(first.tab.payload);
      expect(session.publishDerivedTabPayload(receipt,fields,{computedSource:{...source,manager:peer.manager}})).toBe(false);
      expect(session.publishDerivedTabPayload(receipt,fields,{computedSource:{...source,revision:source.revision+1}})).toBe(false);
      expect(session.publishDerivedTabPayload(receipt,{...fields,'config.view':'values'},{computedSource:source})).toBe(false);
      expect(JSON.stringify(first.tab.payload)).toBe(beforeOwner);
      expect(session.publishDerivedTabPayload(receipt,fields,{computedSource:source})).toBe(true);
      expect(first.tab.payload.stats).toEqual(fields.stats);
      expect(first.tab.payload.config.statsPanelModel).toEqual(report);
      expect(first.tab.payload.dataViews).toEqual(first.manager.serialize({includeData:true}));
      expect(first.tab.userRevision).toBe(receipt.revision);
      expect(JSON.stringify(peer.tab.payload)).toBe(beforePeer);
      const published = JSON.stringify(first.tab.payload);
      session.markTabUserModified(first.tab,'actual-edit',{origin:'user',captureCanonical:false});
      expect(session.publishDerivedTabPayload(receipt,fields,{computedSource:source})).toBe(false);
      expect(JSON.stringify(first.tab.payload)).toBe(published);
      expect(JSON.stringify(peer.tab.payload)).toBe(beforePeer);
    } finally { first.manager.destroy(); peer.manager.destroy(); }
  });

  test('canonical lifecycle projections preserve pending result receipts and existing user-edit identity', () => {
    const owner = createTabWithPayload();
    const sibling = createTabWithPayload();
    const receipt = session.captureDerivedPublicationOwner(owner);
    const revision = session.workspaceState.sessionRevision;
    const siblingPayload = JSON.stringify(sibling.payload);
    session.workspaceState.activeTabId = sibling.id;

    expect(session.updateTabPayload(owner, payload => {
      payload.config.showLegend = false;
      return payload;
    }, { reason: 'automatic-legend-default', origin: 'lifecycle' })).toBe(true);
    expect(owner.payload.config.showLegend).toBe(false);
    expect(owner.userRevision).toBe(receipt.revision);
    expect(owner.userModified).toBe(false);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(session.workspaceState.sessionRevision).toBeGreaterThan(revision);
    expect(session.isDerivedPublicationCurrent(receipt)).toBe(true);
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': {rows:[1,2]}})).toBe(true);
    expect(JSON.stringify(sibling.payload)).toBe(siblingPayload);

    expect(session.updateTabPayload(owner, payload => {
      payload.data[1][0] = 123;
      return payload;
    }, { reason: 'actual-source-edit', origin: 'user' })).toBe(true);
    expect(session.isDerivedPublicationCurrent(receipt)).toBe(false);
    const editedReceipt = session.captureDerivedPublicationOwner(owner);
    const modifiedAt = owner.lastUserModifiedAt;
    expect(session.updateTabPayload(owner, payload => {
      payload.config.showLegend = true;
      return payload;
    }, { reason: 'automatic-legend-default', origin: 'lifecycle' })).toBe(true);
    expect(owner.userModified).toBe(true);
    expect(owner.lastUserModifiedReason).toBe('actual-source-edit');
    expect(owner.lastUserModifiedAt).toBe(modifiedAt);
    expect(session.isDerivedPublicationCurrent(editedReceipt)).toBe(true);
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': null})).toBe(false);
    expect(JSON.stringify(sibling.payload)).toBe(siblingPayload);
  });

  test('export background writes only the owning tab and survives workspace capture', () => {
    const first = createTabWithPayload();
    const second = createTabWithPayload();
    session.workspaceState.activeTabId = first.id;
    expect(session.setExportOptions(first.id, { transparentBackground: true })).toBe(true);
    expect(first.uiState.export.transparentBackground).toBe(true);
    expect(second.uiState?.export).toBeUndefined();
    expect(first.payloadDirty).not.toBe(true);
    expect(first.userModified).toBe(true);
    expect(session.captureWorkspaceUiState(first).export.transparentBackground).toBe(true);
    expect(session.setExportOptions(first.id, { transparentBackground: true })).toBe(false);
    expect(session.setExportOptions(first.id, { transparentBackground: false })).toBe(true);
  });

  test('dirty loaded tab flushes live payload once, then clears payloadDirty', () => {
    const tab = createTabWithPayload();
    tab.loadedFromArchive = true;
    tab.userModified = true;
    tab.payloadDirty = true;
    session.workspaceState.activeTabId = tab.id;
    session.workspaceState.loadedWorkspaces[tab.id] = {
      tabId: tab.id,
      type: tab.type,
      payloadSignature: tab.payloadSignature,
      layoutSignature: tab.layoutSignature
    };
    window.Main.components = {
      registry: {
        box: {
          getPayload: jest.fn(() => ({ type: 'box', data: [['A'], [42]], config: {} }))
        }
      }
    };

    const changed = session.persistActiveTabState(tab, { reason: 'archive-save' });

    expect(changed).toBe(true);
    expect(window.Main.components.registry.box.getPayload).toHaveBeenCalledTimes(1);
    expect(tab.payload.data).toEqual([['A'], [42]]);
    expect(tab.payloadDirty).toBe(false);
    expect(tab.userModified).toBe(true);
    const [metaArg] = window.Main.components.registry.box.getPayload.mock.calls[0] || [];
    expect(metaArg).toEqual(expect.objectContaining({
      tabId: tab.id,
      type: tab.type,
      reason: 'archive-save:authoritative-capture'
    }));
  });

  test('lifecycle dirty reasons do not create user-dirty session state', () => {
    const tab = createTabWithPayload();
    tab.userModified = false;
    tab.payloadDirty = false;

    session.markSessionDirty('activate-switch', { tabId: tab.id, origin: 'lifecycle' });

    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(tab.userModified).toBe(false);
    expect(tab.payloadDirty).toBe(false);
  });

  test('lifecycle-like reason without explicit origin is treated as user dirty', () => {
    const tab = createTabWithPayload();
    tab.userModified = false;
    tab.payloadDirty = false;

    session.markSessionDirty('archive-save', { tabId: tab.id });

    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
  });

  test('persistActiveTabState lifecycle origin can flush state without user-dirty', () => {
    const tab = createTabWithPayload();
    tab.userModified = false;
    tab.payloadDirty = true;
    session.workspaceState.activeTabId = tab.id;
    session.workspaceState.loadedWorkspaces[tab.id] = {
      tabId: tab.id,
      type: tab.type,
      payloadSignature: tab.payloadSignature,
      layoutSignature: tab.layoutSignature
    };
    window.Main.components = {
      registry: {
        box: {
          getPayload: jest.fn(() => ({ type: 'box', data: [['lifecycle-flush']], config: {} }))
        }
      }
    };

    const changed = session.persistActiveTabState(tab, { reason: 'archive-save', origin: 'lifecycle' });

    expect(changed).toBe(true);
    expect(tab.payload.data).toEqual([['lifecycle-flush']]);
    expect(tab.userModified).toBe(false);
    expect(tab.payloadDirty).toBe(false);
    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
  });

  test('user modifications set user-dirty session and payload flags', () => {
    const tab = createTabWithPayload();

    const marked = session.markTabUserModified(tab, 'table-cell-edit', { origin: 'user' });

    expect(marked).toBe(true);
    expect(tab.userModified).toBe(true);
    expect(tab.payloadDirty).toBe(true);
    expect(tab.payloadDirtyReason).toBe('table-cell-edit');
    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
  });

  test('layout-only user modifications do not recapture payload from the live projection', async () => {
    const tab = createTabWithPayload();
    session.workspaceState.activeTabId = tab.id;
    window.Main.components = {
      registry: {
        box: { getPayload: jest.fn(() => ({ type: 'box', data: [['live-projection']] })) }
      }
    };
    const capture = jest.spyOn(session, 'captureCanonicalUserMutationState');

    session.markTabUserModified(tab, 'graph-resize', {
      origin: 'user',
      affectsPayload: false
    });
    await new Promise(resolve => setTimeout(resolve, 5));

    expect(capture).not.toHaveBeenCalled();
    expect(tab.payload.data).toEqual([['Lib1', 'Lib2'], [180, 109], [337, 204]]);
  });

  test('clearSessionDirty clears both session and per-tab user dirty state', () => {
    const tab = createTabWithPayload();
    session.markTabUserModified(tab, 'table-cell-edit', { origin: 'user' });

    session.clearSessionDirty('graph-save-success');

    expect(session.workspaceState.sessionDirty).toBe(false);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(tab.userModified).toBe(false);
    expect(tab.payloadDirty).toBe(false);
  });

  test('stale save cannot clear a newer dirty revision', () => {
    const tab = createTabWithPayload();
    session.markTabUserModified(tab, 'table-cell-edit', { origin: 'user' });
    const savedRevision = session.workspaceState.sessionRevision;

    session.markTabUserModified(tab, 'table-cell-edit', { origin: 'user' });

    expect(session.clearSessionDirty('graph-save-success', savedRevision)).toBe(false);
    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
    expect(tab.userModified).toBe(true);
    expect(tab.payloadDirty).toBe(true);
  });

  test('tab-scoped save clears only the captured tab and keeps sibling edits dirty', () => {
    const savedTab = createTabWithPayload();
    const siblingTab = createTabWithPayload();
    session.markTabUserModified(savedTab, 'axis-thickness', { origin: 'user' });
    session.markTabUserModified(siblingTab, 'title-edit', { origin: 'user' });
    const expectedRevision = session.workspaceState.sessionRevision;
    const coverage = [{ tab: savedTab, userRevision: savedTab.userRevision }];

    const result = session.markTabCoverageSaved(coverage, expectedRevision);

    expect(result).toMatchObject({ status: 'saved', savedTabIds: [savedTab.id], remainingUserEdits: true });
    expect(savedTab.userModified).toBe(false);
    expect(savedTab.payloadDirty).toBe(false);
    expect(siblingTab.userModified).toBe(true);
    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
  });

  test('tab-scoped save leaves a tab dirty when it changes after capture', () => {
    const tab = createTabWithPayload();
    session.markTabUserModified(tab, 'axis-thickness', { origin: 'user' });
    const coverage = [{ tab, userRevision: tab.userRevision }];
    const expectedRevision = session.workspaceState.sessionRevision;
    session.markTabUserModified(tab, 'font-size', { origin: 'user' });

    const result = session.markTabCoverageSaved(coverage, expectedRevision);

    expect(result).toMatchObject({ status: 'stale', savedTabIds: [], remainingUserEdits: true, sessionRevisionMatches: false });
    expect(tab.userModified).toBe(true);
    expect(tab.payloadDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
  });

  test('clean tab on lifecycle activate-switch never reads live payload state', () => {
    // Reproduces the gap where switching tabs (origin: 'lifecycle') triggered a full
    // getPayload() read on the previous tab, even when that tab was clean and
    // loaded-from-disk. A racing component (state.hot still binding) could project
    // a different payload than what was on disk, invalidating the just-restored
    // render cache. Lifecycle-origin persist must be a no-op for clean tabs.
    const tab = createTabWithPayload();
    tab.loadedFromArchive = true;
    tab.userModified = false;
    tab.payloadDirty = false;
    session.workspaceState.activeTabId = tab.id;
    session.workspaceState.loadedWorkspaces[tab.id] = {
      tabId: tab.id,
      type: tab.type,
      payloadSignature: tab.payloadSignature,
      layoutSignature: tab.layoutSignature
    };
    const getPayload = jest.fn(() => ({ type: 'box', data: [['live-leak']], config: {} }));
    window.Main.components = {
      registry: { box: { getPayload } }
    };

    const changed = session.persistActiveTabState(tab, {
      reason: 'activate-switch',
      origin: 'lifecycle'
    });

    expect(changed).toBe(false);
    expect(getPayload).not.toHaveBeenCalled();
    expect(tab.payload.data).toEqual([['Lib1', 'Lib2'], [180, 109], [337, 204]]);
  });

  test('clean canonical payload is preserved when adding a tab', () => {
    const tab = createTabWithPayload();
    tab.userModified = false;
    tab.payloadDirty = false;
    session.workspaceState.activeTabId = tab.id;
    const getPayload = jest.fn(() => ({ type: 'box', data: [['stale-dom']], config: {} }));
    window.Main.components = {
      registry: { box: { getPayload } }
    };

    const changed = session.persistActiveTabState(tab, {
      reason: 'add-tab-before-new',
      origin: 'lifecycle',
      snapshotKind: 'lifecycle-checkpoint'
    });

    expect(changed).toBe(false);
    expect(getPayload).not.toHaveBeenCalled();
    expect(tab.payload.data).toEqual([['Lib1', 'Lib2'], [180, 109], [337, 204]]);
  });

});
