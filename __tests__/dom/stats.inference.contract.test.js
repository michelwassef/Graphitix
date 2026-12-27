describe('Shared statistical inference contract', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.Shared = {};
    global.Shared = window.Shared;
    require('../../js/shared/stats.js');
    require('../../js/shared/statsInference.js');
    require('../../js/shared/stats-table.js');
  });

  afterEach(() => {
    delete global.Shared;
    delete window.Shared;
  });

  test('FWER and FDR procedures retain distinct decision semantics', () => {
    const inference = window.Shared.statsInference;
    expect(inference.getMethodSemantics('holm')).toMatchObject({ criterion: 'alpha', errorControl: 'fwer' });
    expect(inference.getMethodSemantics('tukey')).toMatchObject({ criterion: 'alpha', errorControl: 'fwer' });
    expect(inference.getMethodSemantics('bh')).toMatchObject({ criterion: 'fdr', errorControl: 'fdr' });
    expect(inference.getMethodSemantics('benjamini-yekutieli')).toMatchObject({ method: 'by', criterion: 'fdr' });
  });

  test('alpha and target FDR are separate levels and equality meets the selected criterion', () => {
    const inference = window.Shared.statsInference;
    const alphaSpec = inference.createDecisionSpec({ method: 'holm', level: 0.01, valueKind: 'adjusted-p' });
    const fdrSpec = inference.createDecisionSpec({ method: 'bh', level: 0.1, valueKind: 'adjusted-p' });
    expect(inference.classifyPValue(0.01, alphaSpec)).toMatchObject({ meetsCriterion: true, token: '*', criterion: 'alpha' });
    expect(inference.classifyPValue(0.011, alphaSpec)).toMatchObject({ meetsCriterion: false, token: 'NS' });
    expect(inference.classifyPValue(0.1, fdrSpec)).toMatchObject({ meetsCriterion: true, token: 'Discovery', criterion: 'fdr' });
    expect(inference.classifyPValue(0.101, fdrSpec)).toMatchObject({ meetsCriterion: false, token: 'No discovery' });
  });

  test('prepared inference levels install on their exact owner before deferred notification', () => {
    const previousMain=window.Main;
    const tabs=[{id:'A',type:'box'},{id:'B',type:'box'}];
    const states=new Map([['A',{schemaVersion:1,alpha:.02,targetFdr:.1}],['B',{schemaVersion:1,alpha:.03,targetFdr:.2}]]);
    window.Main={session:{workspaceState:{tabs},getActiveTab:()=>tabs[0],getTabById:id=>tabs.find(tab=>tab.id===id)}};
    window.Shared.workspaceTabs={getSharedControlState:tab=>states.get(tab.id),ensureSharedControlState:tab=>{
      if(!states.has(tab.id)) states.set(tab.id,{});
      return states.get(tab.id);
    },clearSharedControlState:tab=>states.delete(tab.id)};
    const inference=window.Shared.statsInference;
    const observed=[];
    const listener=event=>observed.push({detail:event.detail,state:inference.getState({tab:tabs[0]})});
    window.addEventListener('stats:inference-change',listener);
    try{
      const prepared=inference.prepareTabState(tabs[0],{schemaVersion:1,alpha:.05,targetFdr:.05});
      expect(inference.getAlpha({tab:tabs[0]})).toBe(.02);
      expect(observed).toEqual([]);
      expect(prepared.install()).toBe(true);
      expect(inference.getAlpha({tab:tabs[0]})).toBe(.05);
      expect(inference.getAlpha({tab:tabs[1]})).toBe(.03);
      expect(observed).toEqual([]);
      expect(prepared.notify()).toBe(true);
      expect(observed).toHaveLength(1);
      expect(observed[0].state).toEqual({schemaVersion:1,alpha:.05,targetFdr:.05});
      expect(prepared.notify()).toBe(false);
      const stale=inference.prepareTabState(tabs[0],null);
      states.get('A').alpha=.04;
      expect(stale.install()).toBe(false);
      expect(inference.getAlpha({tab:tabs[0]})).toBe(.04);
      const clear=inference.prepareTabState(tabs[0],null);
      expect(clear.install()).toBe(true);
      expect(inference.captureTabState(tabs[0])).toBeNull();
      expect(clear.notify()).toBe(true);
      expect(states.get('B')).toEqual({schemaVersion:1,alpha:.03,targetFdr:.2});
    }finally{
      window.removeEventListener('stats:inference-change',listener);
      window.Main=previousMain;
    }
  });

  test('graded figure labels use conventional bands without changing inferential decisions', () => {
    const inference = window.Shared.statsInference;
    const spec = inference.createDecisionSpec({ method: 'tukey', level: 0.05, valueKind: 'adjusted-p' });
    for(const [p, token] of [[1,'ns'],[0.050001,'ns'],[0.05,'*'],[0.01,'**'],
      [0.001,'***'],[0.0001,'****'],[0,'****']]){
      expect(inference.formatSignificanceToken(p, spec, 'stars')).toBe(token);
      expect(inference.formatSignificanceToken(p, spec, 'decision')).toBe(p <= 0.05 ? '*' : 'NS');
      expect(inference.classifyPValue(p, spec).token).toBe(p <= 0.05 ? '*' : 'NS');
    }
    const fdr = inference.createDecisionSpec({ method: 'bh', level: 0.1 });
    const strict = inference.createDecisionSpec({ method: 'holm', level: 0.01 });
    expect(inference.formatSignificanceToken(0.004, fdr, 'stars')).toBe('Discovery');
    expect(inference.formatSignificanceToken(0.02, strict, 'stars')).toBe('NS');
    expect(inference.formatSignificanceToken(NaN, spec, 'stars')).toBe('');
    expect(inference.normalizeSignificanceLabelMode('stars')).toBe('stars');
    expect(inference.normalizeSignificanceLabelMode('unknown')).toBe('p');
  });

  test('pre-analysis controls show alpha plus target FDR only when the selected analysis requires both', () => {
    const inference = window.Shared.statsInference;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const config = { method: 'bh', includeOverall: true, includeComparisons: true, source: 'unit-controls' };
    const controller = inference.mountControls(host, config);
    expect(host.querySelector('[data-stats-inference-key="alpha"]')).toBeTruthy();
    expect(host.querySelector('[data-stats-inference-key="targetFdr"]')).toBeTruthy();
    expect(host.textContent).toMatch(/Overall-test significance level/);
    expect(host.textContent).toMatch(/Pairwise target FDR/);

    controller.destroy();
    const descriptive = document.createElement('div');
    document.body.appendChild(descriptive);
    inference.mountControls(descriptive, { includeOverall: false, includeComparisons: false, source: 'unit-none' });
    expect(descriptive.hidden).toBe(true);
    expect(descriptive.querySelector('input')).toBeNull();
  });


  test('detached, replaced and inactive inference fields cannot mutate an owner or invoke its callback', () => {
    require('../../js/shared/componentLifecycle.js');
    const previousMain = window.Main;
    const tabs = [{id:'A', type:'box'}, {id:'B', type:'box'}];
    let active = tabs[0];
    const states = new Map(tabs.map(tab => [tab.id, {}]));
    window.Main = {session: {
      getActiveTab: () => active,
      getTabById: id => tabs.find(tab => tab.id === id),
      updateTabPayload: jest.fn(() => true)
    }};
    window.Shared.workspaceTabs = {
      getSharedControlState: tab => states.get(tab.id),
      ensureSharedControlState: tab => states.get(tab.id)
    };
    try {
      const inference = window.Shared.statsInference;
      const root = document.createElement('section');
      root.dataset.workspaceTabId = 'A';
      const host = root.appendChild(document.createElement('div'));
      document.body.appendChild(root);
      const onChange = jest.fn();
      const controller = inference.mountControls(host, {
        tabId: () => active.id, method:'bh', includeOverall:true, includeComparisons:true, onChange
      });
      const field = key => host.querySelector('[data-stats-inference-key="'+key+'"]');
      const change = (input,value) => {
        input.value = String(value);
        input.dispatchEvent(new Event('change', {bubbles:true}));
      };
      const stale = field('alpha');
      controller.refresh();
      change(stale,.02);
      expect(onChange).not.toHaveBeenCalled();
      expect(states.get('A')).toEqual({});
      const alpha = field('alpha');
      const fdr = field('targetFdr');
      active = tabs[1];
      controller.refresh();
      expect(host.dataset.statsInferenceTabId).toBe('A');
      change(alpha,.03);
      change(fdr,.04);
      expect(states.get('A')).toEqual({});
      expect(states.get('B')).toEqual({});
      expect(onChange).not.toHaveBeenCalled();
      active = tabs[0];
      root.remove();
      change(alpha,.03);
      expect(states.get('A')).toEqual({});
      document.body.appendChild(root);
      controller.refresh();
      change(field('alpha'),.01);
      expect(inference.getAlpha({tabId:'A'})).toBe(.01);
      expect(inference.getAlpha({tabId:'B'})).toBe(.05);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({key:'alpha',tabId:'A'}));
      controller.destroy();
    } finally {
      window.Main = previousMain;
    }
  });

  test('FDR-only analyses use a generic Target FDR label rather than implying a separate overall test', () => {
    const inference = window.Shared.statsInference;
    const host = document.createElement('div');
    document.body.appendChild(host);
    inference.mountControls(host, {
      method: 'bh',
      includeOverall: false,
      includeComparisons: true,
      source: 'unit-fdr-only'
    });
    expect(host.textContent).toMatch(/Target FDR/);
    expect(host.textContent).not.toMatch(/Pairwise target FDR/);
    expect(host.querySelector('[data-stats-inference-key="alpha"]')).toBeNull();
    expect(host.querySelector('[data-stats-inference-key="targetFdr"]')).toBeTruthy();
  });

  test('stats tables render decisions only from explicit structured inference metadata and preserve it in the DOM', () => {
    const inference = window.Shared.statsInference;
    const target = document.createElement('div');
    target.id = 'statsResults';
    document.body.appendChild(target);
    const spec = inference.createDecisionSpec({
      method: 'holm',
      level: 0.01,
      valueKind: 'adjusted-p'
    });

    window.Shared.statsTable.render({
      target,
      caption: 'Pairwise comparisons',
      section: 'comparisons',
      columns: [
        { key: 'comparison', label: 'Comparison', align: 'left' },
        { key: 'padj', label: 'Holm-adjusted p', align: 'right' }
      ],
      rows: [{
        comparison: 'A vs B',
        padj: { type: 'pValue', value: 0.008, __statsInference: spec }
      }],
      options: { fileName: 'inference-contract' }
    });
    window.Shared.statsReporting.enhancePanelNow(target, 'inference-contract-test');

    const pCell = target.querySelector('td[data-stats-pvalue-raw]');
    expect(pCell).toBeTruthy();
    expect(pCell.dataset.statsInferenceCriterion).toBe('alpha');
    expect(pCell.dataset.statsInferenceLevel).toBe('0.01');
    expect(pCell.dataset.statsInferenceMethod).toBe('holm');
    expect(pCell.dataset.statsInferenceValueKind).toBe('adjusted-p');
    expect(pCell.querySelector('.stats-significance-badge')?.textContent).toBe('*');

    const untyped = document.createElement('div');
    document.body.appendChild(untyped);
    window.Shared.statsTable.render({
      target: untyped,
      columns: [{ key: 'p', label: 'p-value', align: 'right' }],
      rows: [{ p: 0.00001 }]
    });
    window.Shared.statsReporting.enhancePanelNow(untyped, 'inference-contract-untyped');
    expect(untyped.querySelector('.stats-significance-badge')).toBeNull();
  });


  test('generic stats-panel capture and restore preserves inference metadata for reopen parity', () => {
    const source = document.createElement('div');
    const table = document.createElement('table');
    const tbody = document.createElement('tbody');
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.textContent = '0.008';
    cell.dataset.statsPvalueRaw = '0.008';
    cell.dataset.statsPvalueOperator = '=';
    cell.dataset.statsInferenceCriterion = 'alpha';
    cell.dataset.statsInferenceLevel = '0.01';
    cell.dataset.statsInferenceMethod = 'holm';
    cell.dataset.statsInferenceErrorControl = 'fwer';
    cell.dataset.statsInferenceValueKind = 'adjusted-p';
    cell.dataset.statsInferenceDecisionLabel = 'Significant';
    cell.dataset.statsInferenceNegativeDecisionLabel = 'Not significant';
    row.appendChild(cell);
    tbody.appendChild(row);
    table.appendChild(tbody);
    source.appendChild(table);
    document.body.appendChild(source);

    const saved = window.Shared.statsReporting.capturePanelModel(source);
    const restored = document.createElement('div');
    document.body.appendChild(restored);
    const result = window.Shared.statsReporting.restorePanelModel(restored, saved);

    expect(result.restoredMain).toBe(true);
    const restoredCell = restored.querySelector('td[data-stats-pvalue-raw]');
    expect(restoredCell).toBeTruthy();
    expect(restoredCell.dataset.statsInferenceCriterion).toBe('alpha');
    expect(restoredCell.dataset.statsInferenceLevel).toBe('0.01');
    expect(restoredCell.dataset.statsInferenceMethod).toBe('holm');
    expect(restoredCell.dataset.statsInferenceErrorControl).toBe('fwer');
    expect(restoredCell.dataset.statsInferenceValueKind).toBe('adjusted-p');
    expect(restoredCell.querySelector('.stats-significance-badge')?.textContent).toBe('*');
  });


  test('inference decisions use one-or-none tokens rather than a threshold-derived star ladder', () => {
    const inference = window.Shared.statsInference;
    const spec = inference.createDecisionSpec({ method: 'holm', level: 0.05, valueKind: 'adjusted-p' });
    expect(inference.classifyPValue(0.049, spec).token).toBe('*');
    expect(inference.classifyPValue(0.0049, spec).token).toBe('*');
    expect(inference.classifyPValue(0.000049, spec).token).toBe('*');
    expect(inference.classifyPValue(0.051, spec).token).toBe('NS');
  });

  test('invalid probabilities never receive an inferential decision', () => {
    const inference = window.Shared.statsInference;
    const alphaSpec = inference.createDecisionSpec({ method: 'holm', level: 0.05, valueKind: 'adjusted-p' });
    const fdrSpec = inference.createDecisionSpec({ method: 'bh', level: 0.05, valueKind: 'adjusted-p' });
    [-0.001, 1.001, Number.NaN, Number.POSITIVE_INFINITY, null, '', false, true].forEach(value => {
      expect(inference.classifyPValue(value, alphaSpec)).toMatchObject({ valid: false, meetsCriterion: false, token: '', label: '' });
      expect(inference.classifyPValue(value, fdrSpec)).toMatchObject({ valid: false, meetsCriterion: false, token: '', label: '' });
    });
  });

});

// Source identities must not be interpreted as compact trace positions.
describe('Dataset selection projection', () => {
  test('preserves unavailable requests, sparse identities and explicit empty selections', () => {
    jest.resetModules();
    window.Shared = {};
    global.Shared = window.Shared;
    require('../../js/shared/statsInference.js');
    const resolve = window.Shared.statsInference.resolveDatasetSelection;
    expect(resolve([0,5], [0,1,5], true)).toEqual({ requested:new Set([0,1,5]), effective:new Set([0,5]) });
    expect(resolve([0,5], [], true)).toEqual({ requested:new Set(), effective:new Set() });
    expect(resolve([0,5], [], false)).toEqual({ requested:new Set([0,5]), effective:new Set([0,5]) });
    delete global.Shared;
    delete window.Shared;
  });
});

describe('Shared XY prediction live publication',()=>{
  let originalShared,originalGlobalShared,originalMain,originalJStat;
  beforeEach(()=>{
    jest.resetModules();
    originalShared=window.Shared;originalGlobalShared=global.Shared;
    originalMain=window.Main;originalJStat=window.jStat;
    window.Shared={};global.Shared=window.Shared;
    window.jStat=require('../../libs/jstat.min.js').jStat;
    require('../../js/shared/stats.js');
    require('../../js/shared/regression.js');
    require('../../js/shared/dataTransforms.js');
    require('../../js/shared/summaryData.js');
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataViews.js');
    require('../../js/shared/statsInference.js');
  });
  afterEach(()=>{
    window.Shared=originalShared;global.Shared=originalGlobalShared;
    window.Main=originalMain;window.jStat=originalJStat;
  });

  test('mounted prediction preferences use one explicit owner history and do not replay detached controls',()=>{
    const Shared=window.Shared;
    const regression=Shared.regressionTools;
    const tab={id:'a',type:'scatter'},other={id:'b',type:'scatter'};
    const a={tabId:tab.id,preferences:regression.normalizeXYPredictionPreferences({predictionExpanded:true})};
    const b={tabId:other.id,preferences:regression.normalizeXYPredictionPreferences({predictionExpanded:true})};
    let active=tab;
    const api={workspaceState:{tabs:[tab,other],documentGeneration:1},getActiveTab:()=>active};
    window.Main={session:api};
    for(const owner of [a,b]){
      owner.cache={};owner.managers={hot:{},dataViews:{refresh:jest.fn()}};
    }
    const owners=new Map([[tab,a],[other,b]]);
    Shared.hot={getOwnedTable:tab=>owners.get(tab)?.managers.hot,
      getAttachedDataViewsManager:table=>[a,b].find(owner=>owner.managers.hot===table)?.managers.dataViews};
    let accept=false;
    const commitSettings=jest.fn((_type,owner,command)=>{
      const prepared=command.preparePredictionChange({config:{}},command.next);
      if(!accept||!command.isLive()) return false;
      command.project(command.next,'commit',{change:prepared});return true;
    });
    Shared.componentLifecycle={resolveTabIdFromTarget:()=>active.id,
      resolveComponentRuntimeOwner:(_type,{tabId})=>({tab:[tab,other].find(t=>t.id===tabId)}),statsCalculation:{commitSettings}};
    const host=document.createElement('div');document.body.appendChild(host);
    const adapter={isLive:owner=>[...owners.values()].includes(owner),isCurrentOwner:owner=>owner===(active===tab?a:b),read:owner=>owner.preferences,
      write:(owner,prefs)=>{owner.preferences=prefs;},reconcile:jest.fn(),
      prepareFitChange:()=>({changed:false}),
      readReportSeries:jest.fn(owner=>[{sourceDataset:fixture(owner.tabId).sourceDataset,label:'First response'}]),
      project:owner=>project(owner)};
    const project=owner=>Shared.statsInference.projectOwnedXYPredictionControls({
      host,owner,componentKey:'scatter',adapter,view:{settings:owner.preferences.predictionSettings,
        expanded:owner.preferences.predictionExpanded,eligible:true,grouped:true,inheritedConfidence:95,
        observationUnit:'individual'}});
    expect(project(a)).toBe(true);
    const enable=host.querySelector('input[type="checkbox"]');
    enable.checked=true;enable.dispatchEvent(new Event('change'));
    expect(a.preferences.predictionSettings.enabled).toBe(false);
    expect(adapter.reconcile).not.toHaveBeenCalled();
    accept=true;
    enable.dispatchEvent(new Event('change'));
    expect(a.preferences.predictionSettings.enabled).toBe(true);
    expect(adapter.reconcile).not.toHaveBeenCalled();
    expect(adapter.readReportSeries).toHaveBeenCalledWith(a);
    const datasets=Array.from(host.querySelectorAll('select')).find(node=>node.closest('label').textContent.startsWith('Datasets'));
    datasets.value='selected';datasets.dispatchEvent(new Event('change'));
    expect(a.preferences.predictionSettings.datasetIds).toEqual([fixture(a.tabId).sourceDataset.datasetId]);
    expect(adapter.reconcile).not.toHaveBeenCalled();
    // Enabling the report alone does not change observation admission.
    // Enabling unknown sample admission does, and must reconcile the fit.
    const unknowns=Array.from(host.querySelectorAll('label')).find(label=>
      label.textContent.includes('Include unknown samples from input table')).querySelector('input');
    unknowns.checked=true;unknowns.dispatchEvent(new Event('change'));
    expect(a.preferences.predictionSettings.includeUnknowns).toBe(true);
    expect(adapter.reconcile).toHaveBeenCalledTimes(1);
    expect(commitSettings).toHaveBeenLastCalledWith('scatter',a,expect.objectContaining({history:true,sourceHistory:true}));
    const input=host.querySelector('textarea');input.value='2';
    Array.from(host.querySelectorAll('button')).find(node=>node.textContent==='Add targets').click();
    expect(a.preferences.predictionSettings.targets[0].target).toBe(2);
    expect(adapter.reconcile).toHaveBeenCalledTimes(1);
    const command=commitSettings.mock.calls.at(-1)[2];
    const undo={predictionSettings:{...a.preferences.predictionSettings,targets:[]}};
    const replay=state=>command.project(state,'undo',{change:command.preparePredictionChange({config:{}},state)});
    replay(undo);
    expect(a.preferences.predictionSettings.targets).toEqual([]);
    replay(command.next);
    expect(a.preferences.predictionSettings.targets[0].target).toBe(2);
    active=other;project(b);
    expect(command.isLive()).toBe(true);
    replay(undo);
    expect(a.preferences.predictionSettings.targets).toEqual([]);
    owners.delete(tab);
    expect(command.isLive()).toBe(false);
    expect(b.preferences.predictionSettings.enabled).toBe(false);
    enable.dispatchEvent(new Event('change'));
    expect(b.preferences.predictionSettings.enabled).toBe(false);
    host.remove();
  });

  function fixture(sourceIdentity){
    const Shared=window.Shared;
    const matrix=[['X','Y'],[1,2.1],[2,4],[3,6.2],[4,7.9]];
    const evidence={sourceIdentity,sourceRevision:1,rowIds:[0,1,2,3,4],columnIds:[0,1]};
    const sourceDataset=Shared.summaryData.bindXYSourceDatasets(evidence,{
      kind:'raw',xColumns:[0],responseBlocks:[[1]]
    })[0];
    return {matrix,evidence,sourceDataset};
  }

  test('live publication uses the actual owner manager, revision and fit outcomes; stale intent cannot replace the report',()=>{
    const Shared=window.Shared;
    const tools=Shared.regressionTools;
    const a=fixture('owner-a'),b=fixture('owner-b');
    const make=entry=>{
      const manager=Shared.dataViews.createManager({componentKey:'scatter',initialData:entry.matrix,
        onPresentationViewChanged:jest.fn()});
      const table={manager};
      const tab={id:entry.evidence.sourceIdentity,type:'scatter',payload:{data:entry.matrix,evidence:entry.evidence}};
      const owner={tabId:tab.id,cache:{},managers:{hot:table,dataViews:manager}};
      return {...entry,tab,owner,manager,table};
    };
    const first=make(a),second=make(b),tabs=[first,second];
    window.Main={};
    require('../../js/main/session.js');
    window.Main.session.workspaceState.tabs=tabs.map(x=>x.tab);
    Shared.componentLifecycle={resolveComponentRuntimeOwner:(type,{tabId})=>({
      tab:tabs.find(x=>x.tab.id===tabId&&x.tab.type===type)?.tab
    })};
    Shared.hot={getOwnedTable:tab=>tabs.find(x=>x.tab===tab)?.table,
      getAttachedDataViewsManager:table=>table.manager};
    Shared.linkedDatasets={sourceAxes:{resolveOwner:payload=>payload.evidence}};
    const settings={enabled:true,targets:[{id:'p',direction:'forward',target:2.5}],forwardInterval:'mean'};
    let currentSettings=settings,fitCurrent=true,fitSignature='fit-a';
    const capture=()=>Shared.statsInference.captureXYPredictionPublication({componentKey:'scatter',owner:first.owner,
      sourceEvidence:first.evidence,readSettings:()=>currentSettings,readFitSignature:()=>fitSignature,isFitCurrent:()=>fitCurrent});
    const publish=(receipt,input,cached=false)=>{
      const prepared=receipt[cached?'prepareCached':'prepare'](input);
      if(!prepared?.isCurrent()) return null;
      const publication=first.manager.prepareComputedPublication([prepared.operation]);
      if(!publication?.publish({deferNotifications:true})) return null;
      const result=publication.getResult('scatter:predictions');
      prepared.stamp(result);
      publication.notify();
      return result;
    };
    const outputCurrent=(owner=first.owner)=>Shared.statsInference.isXYPredictionOutputCurrent({
      owner,componentKey:'scatter',settings:currentSettings,fitSignature
    });
    const dataset=first.sourceDataset;
    expect(dataset).toBeTruthy();
    const points=first.matrix.slice(1).map(([x,y],i)=>({x,y,sourceDataset:dataset,
      sourceBinding:{rowId:i+1,xColumnIds:[0],columnIds:[1]}}));
    const fitOptions={mode:'linear',method:'ols',observationUnit:'individual'};
    const cache=tools.ownerXYFitCache(first.owner);
    const model=tools.fitRegression(points,{...fitOptions,xyFitCache:cache});
    expect(model.xyFitIdentity).toBeTruthy();
    expect(cache.stats().size).toBe(1);
    const args={series:[{sourceDataset:dataset,points,label:'A'}],
      outcomes:[{sourceDataset:dataset,model}],observationUnit:'individual',fitOptions};
    const receipt=capture(),untouched=second.manager.serialize();
    expect(receipt).toBeTruthy();
    const output=publish(receipt,args);
    expect(output.title).toBe('Predictions');
    expect(output.summary.report.status).toBe('ok');
    expect(outputCurrent()).toBe(true);
    expect(outputCurrent(second.owner)).toBe(false);
    fitSignature='different';expect(outputCurrent()).toBe(false);
    fitSignature='fit-a';expect(outputCurrent()).toBe(true);
    expect(output.data[0].slice(0,6)).toEqual(['Dataset','Direction','Known value','Estimate','Estimate status','Reason']);
    const estimateColumn=output.data[0].indexOf('Estimate');
    expect(output.data[1][estimateColumn]).toBeCloseTo(model.predict(2.5),12);
    expect(first.manager.getAnalysisViewId()).toBe('raw');
    expect(Shared.dataViewPersistence.verifyXYPredictionArchiveReceipt(output)).toBe(true);
    const saved=JSON.parse(JSON.stringify(first.manager.serialize()));
    const savedView=saved.views.find(view=>view.id===output.id);
    expect(Shared.dataViewPersistence.verifyXYPredictionArchiveReceipt(savedView)).toBe(true);
    for(const mutate of [
      view=>{delete view.summary.archiveReceipt;},
      view=>{view.summary.archiveReceipt.version+=1;},
      view=>{view.transformSpec.numericalVersion+=1;},
      view=>{view.summary.archiveReceipt.archiveFits.entries[0].model+=' ';},
      view=>{view.summary.report.outcomes[0].estimate+=1;},
      view=>{view.summary.archiveReceipt.fitContextSignature+='invalid';}
    ]){
      const altered=JSON.parse(JSON.stringify(savedView));mutate(altered);
      expect(Shared.dataViewPersistence.verifyXYPredictionArchiveReceipt(altered)).toBe(false);
      expect(Shared.dataViewPersistence.recomputeDependents(saved.views.map(view=>view.id===altered.id?altered:view),
        'raw',{preserveMaterialized:true}).views.find(view=>view.id===altered.id).sourceDataStale).toBe(true);
    }
    const modified=JSON.parse(JSON.stringify(savedView));
    modified.data[1][estimateColumn]+=1;
    expect(Shared.dataViewPersistence.verifyXYPredictionArchiveReceipt(modified)).toBe(false);
    const badGraph=saved.views.map(view=>view.id===modified.id?modified:view);
    expect(Shared.dataViewPersistence.recomputeDependents(badGraph,'raw',{preserveMaterialized:true})
      .views.find(view=>view.id===modified.id).sourceDataStale).toBe(true);
    const previousCache=first.owner.cache.xyFit;
    delete first.owner.cache.xyPredictionPublication;
    delete first.owner.cache.xyFit;
    expect(outputCurrent()).toBe(false);
    const needsAdmission=()=>Shared.statsInference.needsXYPredictionArchiveAdmission({
      owner:first.owner,componentKey:'scatter',settings:currentSettings,fitSignature});
    expect(needsAdmission()).toBe(true);
    expect(Shared.statsInference.restoreXYPredictionArchiveOutput({owner:first.owner,componentKey:'scatter',
      context:{sourceEvidence:first.evidence,predictionSeries:args.series,observationUnit:'individual'},
      settings:currentSettings,fitSignature,fitOptions})).toBe(true);
    expect(outputCurrent()).toBe(true);
    expect(first.owner.cache.xyFit).not.toBe(previousCache);
    expect(needsAdmission()).toBe(false);
    // Keep the original cache for the subsequent existing cache-reuse assertions.
    first.owner.cache.xyFit=previousCache;
    first.manager.activateView(output.id);
    currentSettings={...settings,targets:[{id:'p',direction:'forward',target:3}]};
    expect(publish(receipt,args)).toBeNull();
    expect(outputCurrent()).toBe(false);
    const fitSpy=jest.spyOn(tools,'fitRegression');
    const before=cache.stats();
    const replacement=publish(capture(),args,true);
    expect(fitSpy).not.toHaveBeenCalled();
    fitSpy.mockRestore();
    expect(cache.stats().hits).toBe(before.hits+1);
    expect(replacement.id).toBe(output.id);
    expect(first.manager.getActiveViewId()).toBe(output.id);
    expect(replacement.data[1][estimateColumn]).toBeCloseTo(model.predict(3),12);
    expect(outputCurrent()).toBe(true);
    const priorRequest=capture();
    const fitReceipt=window.Main.session.captureDerivedPublicationOwner(first.tab,{scope:'xy-fit'});
    const peerReceipt=window.Main.session.captureDerivedPublicationOwner(second.tab,{scope:'xy-prediction'});
    expect(Shared.statsInference.invalidateXYPredictionOutput({owner:first.owner,componentKey:'scatter'})).toBe(true);
    expect(window.Main.session.isDerivedPublicationCurrent(priorRequest.receipt)).toBe(false);
    expect(window.Main.session.isDerivedPublicationCurrent(fitReceipt)).toBe(true);
    expect(window.Main.session.isDerivedPublicationCurrent(peerReceipt)).toBe(true);
    expect(publish(priorRequest,args)).toBeNull();
    expect(publish(priorRequest,args,true)).toBeNull();
    expect(first.manager.getView(output.id).sourceDataStale).toBe(true);
    expect(outputCurrent()).toBe(false);
    expect(publish(capture(),args,true).id).toBe(output.id);
    expect(outputCurrent()).toBe(true);
    const changed={...args,series:[{...args.series[0],points:points.map((point,i)=>i===0?{...point,y:point.y+1}:point)}]};
    expect(publish(capture(),changed,true)).toBeNull();
    expect(first.manager.getView(output.id).data).toEqual(replacement.data);
    const savedCache=first.owner.cache.xyFit;
    first.owner.cache.xyFit=tools.ownerXYFitCache(second.owner);
    expect(publish(capture(),args,true)).toBeNull();
    first.owner.cache.xyFit=savedCache;
    const stale=capture();
    fitCurrent=false;expect(publish(stale,args)).toBeNull();
    expect(publish(stale,args,true)).toBeNull();fitCurrent=true;
    first.tab.payload={...first.tab.payload,evidence:{...first.evidence,sourceRevision:2}};
    expect(publish(stale,args)).toBeNull();
    expect(outputCurrent()).toBe(false);
    first.tab.payload={...first.tab.payload,evidence:first.evidence};
    first.manager.updateActiveData([['X','Y'],[1,3],[2,4]]);
    expect(publish(stale,args)).toBeNull();
    expect(outputCurrent()).toBe(false);
    expect(second.manager.serialize()).toEqual(untouched);
    first.owner.managers.dataViews=second.manager;
    expect(capture()).toBeNull();
    first.manager.destroy();second.manager.destroy();
  });
});

describe('Shared XY prediction controls',()=>{
  let host,owner,other,active,controller,settings,expanded,eligible,grouped,datasets,onChange,onDisclosure,allocate;
  const project=()=>controller.project(owner,{settings,datasets,grouped,eligible,expanded,
    reason:'Linear OLS is required.',inheritedConfidence:95,observationUnit:'individual'});
  const field=label=>[...host.querySelectorAll('label')].find(node=>node.textContent.trim()===label)?.querySelector('input,select,textarea')
    || [...host.querySelectorAll('label')].find(node=>node.firstElementChild?.textContent===label)?.querySelector('input,select,textarea');
  const change=(node,value)=>{
    if(node.type==='checkbox') node.checked=value;else node.value=String(value);
    node.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const button=label=>[...host.querySelectorAll('button')].find(node=>node.textContent===label);
  beforeEach(()=>{
    jest.resetModules();document.body.innerHTML='';window.Shared={};global.Shared=window.Shared;
    require('../../js/shared/componentLifecycle.js');
    require('../../js/shared/dataTransforms.js');
    require('../../js/shared/regression.js');
    require('../../js/shared/statsInference.js');
    owner={tabId:'A'};other={tabId:'B'};active=owner;
    window.Main={session:{getActiveTab:()=>({id:active.tabId})}};
    const root=document.createElement('section');root.dataset.workspaceTabId='A';
    host=root.appendChild(document.createElement('div'));document.body.appendChild(root);
    settings=window.Shared.regressionTools.normalizeXYPredictionSettings();
    datasets=[{id:2,label:'A'},{id:7,label:'A'}];grouped=true;eligible=true;expanded=false;
    let sequence=0;
    allocate=jest.fn(()=>++sequence);
    onChange=jest.fn((bound,next)=>{settings=next;project();});
    onDisclosure=jest.fn((bound,next)=>{expanded=next;project();});
    controller=window.Shared.statsInference.createXYPredictionControls(host,{
      isCurrentOwner:bound=>bound===active,onSettingsChange:onChange,onDisclosureChange:onDisclosure,
      allocateTargetId:allocate
    });
    project();
  });
  afterEach(()=>{controller.destroy();delete global.Shared;delete window.Shared;delete window.Main;});
  test('ordinary settings are committed once, while disclosure is separate',()=>{
    expect(host.querySelector('details').open).toBe(false);
    const details=host.querySelector('details');details.open=true;
    details.dispatchEvent(new Event('toggle'));
    expect(onDisclosure).toHaveBeenCalledWith(owner,true);
    expect(onChange).not.toHaveBeenCalled();
    change(field('Enable predictions and interpolation'),true);
    expect(settings.enabled).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    change(field('Include unknown samples from input table'),true);
    expect(settings.includeUnknowns).toBe(true);
    change(field('Forward interval'),'prediction');
    expect(settings.forwardInterval).toBe('prediction');
    expect(field('Unknown-sample forward interval').value).toBe('inherit');
    change(field('Unknown-sample forward interval'),'none');
    change(field('Unknown-sample inverse interval'),'mean');
    expect(settings.unknownForwardInterval).toBe('none');
    expect(settings.unknownInverseInterval).toBe('mean');
    expect(settings.forwardInterval).toBe('prediction');
    change(field('Unknown-sample forward interval'),'inherit');
    expect(settings).not.toHaveProperty('unknownForwardInterval');
    change(field('Report confidence (%) — blank to inherit 95%'),'90,5');
    expect(settings.confidenceLevel).toBe(90.5);
    change(field('Report confidence (%) — blank to inherit 95%'),'100');
    expect(settings.confidenceLevel).toBe(90.5);
    expect(field('Report confidence (%) — blank to inherit 95%').getAttribute('aria-invalid')).toBe('true');
  });
  test('batch paste, duplicate quantities and individual target edits retain stable IDs',()=>{
    change(field('Enable predictions and interpolation'),true);
    let values=field('Additional targets (one per line or tab-separated)');
    values.value='1,5\n2\t2';button('Add targets').click();
    expect(settings.targets.map(t=>[t.id,t.direction,t.target])).toEqual([[1,'forward',1.5],[2,'forward',2],[3,'forward',2]]);
    change(field('New target type'),'inverse');
    values=field('Additional targets (one per line or tab-separated)');values.value='bad\n5';
    button('Add targets').click();
    expect(allocate).toHaveBeenCalledTimes(3);
    values.value='-5';button('Add targets').click();
    expect(settings.targets[3]).toMatchObject({id:4,direction:'inverse',target:-5});
    change(field('X target 2'),'0');
    expect(settings.targets[1]).toMatchObject({id:2,target:0});
    change(field('Forward interval'),'prediction');
    const counts=[...host.querySelectorAll('label')].filter(n=>n.firstElementChild?.textContent==='Independent observations');
    change(counts[0].querySelector('input'),'3');
    expect(settings.targets[0].newObservationCount).toBe(3);
    button('Remove X target 2').click();
    expect(settings.targets.map(t=>t.id)).toEqual([1,3,4]);
  });
  test('group scope retains typed physical IDs, including explicit empty or unavailable selections',()=>{
    change(field('Enable predictions and interpolation'),true);
    change(field('Datasets'),'selected');
    expect(settings.datasetIds).toEqual([2,7]);
    change(field('A (2)'),false);
    expect(settings.datasetIds).toEqual([7]);
    datasets=[{id:2,label:'A'}];project();
    change(field('Unavailable dataset (7)'),false);
    expect(settings.datasetIds).toEqual([]);
    grouped=false;project();
    expect(field('Datasets')).toBeUndefined();
    expect(settings.datasetIds).toEqual([]);
  });
  test('unchanged projection retains draft; stale, detached and inactive events cannot commit',()=>{
    change(field('Enable predictions and interpolation'),true);
    const target=field('Additional targets (one per line or tab-separated)');
    target.value='invalid draft';project();
    expect(field('Additional targets (one per line or tab-separated)')).toBe(target);
    const stale=field('Include unknown samples from input table');
    grouped=false;project();
    change(stale,true);
    expect(settings.includeUnknowns).toBe(false);
    const mounted=field('Include unknown samples from input table');
    active=other;change(mounted,true);
    expect(settings.includeUnknowns).toBe(false);
    active=owner;host.remove();change(mounted,true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  test('unsupported models preserve latent settings without exposing editable requests',()=>{
    change(field('Enable predictions and interpolation'),true);
    eligible=false;project();
    expect(host.textContent).toContain('Linear OLS is required.');
    expect(host.querySelector('input')).toBeNull();
    expect(settings.enabled).toBe(true);
    eligible=true;project();
    expect(field('Enable predictions and interpolation').checked).toBe(true);
  });
});
