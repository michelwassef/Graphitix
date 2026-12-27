describe('Shared.styleUndo', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.Shared = {};
    global.Shared = window.Shared;
    require('../../js/shared/undo.js');
    require('../../js/shared/cartesianAxisPresentation.js');
    require('../../js/shared/styleUndo.js');
    window.Shared.undoManager.clear?.();
  });

  test('records aggregate undo as per-target restore and redo as aggregate apply', () => {
    const { Shared } = window;
    const state = { A: '#111111', B: '#222222' };
    const scopeOptions = [
      { value: 'global', label: 'Global' },
      { value: 'series::A', label: 'A', scopeDataset: 'A', scopeKind: 'series' },
      { value: 'series::B', label: 'B', scopeDataset: 'B', scopeKind: 'series' }
    ];
    const context = { scope: 'global', scopeValue: 'global', scopeDataset: null };
    const snapshots = Shared.styleUndo.captureScopedValues({
      context,
      scopeOptions,
      snapshotContext: ctx => ({ ...ctx }),
      buildContextFromScopeOption(option){
        const [scope, dataset] = String(option.value).split('::');
        return {
          scope,
          scopeValue: option.value,
          scopeDataset: dataset || null
        };
      },
      getter(ctx){
        return ctx.scope === 'series' ? state[ctx.scopeDataset] : state.A;
      }
    });

    state.A = '#ffaa00';
    state.B = '#ffaa00';
    Shared.styleUndo.recordStateChange({
      label: 'test:aggregate-style',
      from: '#111111',
      to: '#ffaa00',
      scopedFrom: snapshots,
      context,
      restoreContext: snapshot => snapshot || context,
      apply(value, applyContext){
        if(applyContext?.scope === 'series'){
          state[applyContext.scopeDataset] = value;
          return;
        }
        state.A = value;
        state.B = value;
      }
    });

    expect(Shared.undoManager.undo()).toBe(true);
    expect(state).toEqual({ A: '#111111', B: '#222222' });
    expect(Shared.undoManager.redo()).toBe(true);
    expect(state).toEqual({ A: '#ffaa00', B: '#ffaa00' });
  });

  test('restores an atomic aggregate snapshot with one callback', () => {
    const { Shared } = window;
    let state = { global: 'square', targets: { A: 'circle', B: 'triangle' } };
    let applyCount = 0;
    const context = { scope: 'global', scopeValue: 'global', scopeDataset: null };
    const capture = () => JSON.parse(JSON.stringify(state));
    const before = Shared.styleUndo.captureAggregateState({ field: 'shape', context, capture });
    state = { global: 'diamond', targets: {} };
    const after = Shared.styleUndo.captureAggregateState({ field: 'shape', context, capture });

    Shared.styleUndo.recordStateChange({
      label: 'test:atomic-style',
      context,
      aggregateFrom: before,
      aggregateTo: after,
      applyAggregate(snapshot){
        applyCount += 1;
        state = JSON.parse(JSON.stringify(snapshot));
      }
    });

    expect(Shared.undoManager.undo()).toBe(true);
    expect(applyCount).toBe(1);
    expect(state).toEqual({ global: 'square', targets: { A: 'circle', B: 'triangle' } });
    expect(Shared.undoManager.redo()).toBe(true);
    expect(applyCount).toBe(2);
    expect(state).toEqual({ global: 'diamond', targets: {} });
  });
  test('owned field history preserves absent overrides, peer fields and inactive tab isolation', () => {
    const {Shared}=window;
    const tabs=[{id:'a'},{id:'b'}];
    let active=tabs[0],live=true;
    const original={a:{'plot:1':{areaFillColor:'#111111',markerFill:'#aaaaaa'}},
      b:{'plot:1':{areaFillColor:'#222222'}}};
    const states=JSON.parse(JSON.stringify(original));
    window.Main={session:{workspaceState:{tabs,documentGeneration:1},getActiveTab:()=>active}};
    try{
      const options={
        tabId:'a',scope:'lineGraphPanel',label:'Area paint',
        changes:{'plot:1':{areaFillColor:'#cc0000',areaFillOpacity:0},'plot:2':{areaFillOpacity:0.6}},
        isActive:()=>active===tabs[0],isLive:()=>live,
        readStyles:()=>states.a,writeStyles:value=>{states.a=value;return true;}
      };
      expect(Shared.styleUndo.commitOwnedStyleFields(options)).toBe(true);
      expect(states.a['plot:1']).toEqual({areaFillColor:'#cc0000',areaFillOpacity:0,markerFill:'#aaaaaa'});
      expect(states.a['plot:2']).toEqual({areaFillOpacity:0.6});
      expect(Shared.styleUndo.commitOwnedStyleFields(options)).toBe(false);
      expect(Shared.undoManager.getTabHistoryInfo('a').stackLength).toBe(1);
      states.a['plot:1'].lineStroke='#123456';
      active=tabs[1];
      expect(Shared.styleUndo.commitOwnedStyleFields({...options,changes:{'plot:1':{areaFillColor:'#ffffff'}}})).toBe(false);
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(true);
      expect(states.a).toEqual({'plot:1':{...original.a['plot:1'],lineStroke:'#123456'}});
      expect(states.b).toEqual(original.b);
      expect(Shared.undoManager.redo({tabId:'a'})).toBe(true);
      expect(states.a['plot:1'].lineStroke).toBe('#123456');
      expect(states.a['plot:1'].areaFillOpacity).toBe(0);
      expect(states.a['plot:2'].areaFillOpacity).toBe(0.6);
      live=false;
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(false);
      expect(states.a['plot:1'].areaFillColor).toBe('#cc0000');
      expect(states.b).toEqual(original.b);
    }finally{delete window.Main;}
  });

  test('overlay history retains absent inherited roles, peer fields and linked color semantics',()=>{
    const {Shared}=window;
    const tabs=[{id:'a'},{id:'b'}];
    let active=tabs[0],live=true;
    const initial={trend:{color:'auto',pattern:'dashed',thickness:2},confidence:{color:'#111111',linkColorToTrend:true},bySeries:{
      B:{trend:{color:'#222222',pattern:'solid',thickness:1}}
    }};
    let state=JSON.parse(JSON.stringify(initial));
    const peer=JSON.parse(JSON.stringify(initial));
    window.Main={session:{workspaceState:{tabs,documentGeneration:1},getActiveTab:()=>active}};
    try{
      const options={
        tabId:'a',scope:'lineGraphPanel',label:'Overlay pattern',
        isActive:()=>active===tabs[0],isLive:()=>live,
        readOverlayStyles:()=>state,writeOverlayStyles:next=>{state=next;return true;},
        resolveStyle:(map,target)=>map.bySeries?.[target.seriesKey]?.[target.key]||map[target.key],
        normalizeStyle:style=>style
      };
      const edit={...options,targets:[{key:'trend',seriesKey:'A'}],patch:{pattern:'dotted'}};
      expect(Shared.styleUndo.commitOwnedOverlayFields(edit)).toBe(true);
      expect(state.bySeries.A.trend).toEqual({color:'auto',pattern:'dotted',thickness:2});
      expect(Shared.styleUndo.commitOwnedOverlayFields(edit)).toBe(false);
      expect(Shared.undoManager.getTabHistoryInfo('a').stackLength).toBe(1);
      active=tabs[1];
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(true);
      expect(state).toEqual(initial);
      expect(peer).toEqual(initial);
      expect(Shared.undoManager.redo({tabId:'a'})).toBe(true);
      expect(state.bySeries.A.trend.pattern).toBe('dotted');
      active=tabs[0];
      expect(Shared.styleUndo.commitOwnedOverlayFields({...options,targets:[{key:'confidence'}],
        patch:{color:'#333333'},patchForTarget:(_target,patch)=>({...patch,linkColorToTrend:false})})).toBe(true);
      expect(state.confidence).toEqual({color:'#333333',linkColorToTrend:false,colorIntent:'explicit'});
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(true);
      expect(state.confidence).toEqual(initial.confidence);
      live=false;
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(false);
      expect(state.bySeries.A.trend.pattern).toBe('dotted');
    }finally{delete window.Main;}
  });

  test('regression display range history restores exact absence and preserves other owners and paint',()=>{
    const {Shared}=window;
    require('../../js/shared/chartStyle.js');
    const tabs=[{id:'a'},{id:'b'}];
    let active=tabs[0],live=true;
    const initial={trend:{color:'#111111',pattern:'dotted'},confidence:{transparency:85}};
    const states={a:JSON.parse(JSON.stringify(initial)),b:{...initial,displaySupport:{mode:'axis'}}};
    const peer=JSON.parse(JSON.stringify(states.b));
    window.Main={session:{workspaceState:{tabs,documentGeneration:1},getActiveTab:()=>active}};
    try{
      const options={
        tabId:'a',scope:'lineGraphPanel',label:'Regression curve range',
        isActive:()=>active===tabs[0],isLive:()=>live,
        readOverlayStyles:()=>states.a,writeOverlayStyles:value=>{states.a=value;return true;}
      };
      const commit=value=>Shared.styleUndo.commitXYRegressionDisplaySupport(value,options);
      expect(commit({mode:'custom',minX:4,maxX:2})).toBe(false);
      expect(commit(null)).toBe(false);
      expect(commit({mode:'fitted'})).toBe(true);
      expect(commit({mode:'fitted'})).toBe(false);
      expect(commit({mode:'custom',minX:2,maxX:4})).toBe(true);
      expect(states.a.displaySupport).toEqual({mode:'custom',minX:2,maxX:4});
      expect(Shared.undoManager.getTabHistoryInfo('a').stackLength).toBe(2);
      states.a.trend={...states.a.trend,color:'#ff0000'};
      active=tabs[1];
      expect(commit({mode:'axis'})).toBe(false);
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(true);
      expect(states.a.displaySupport).toEqual({mode:'fitted'});
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(true);
      expect(Object.hasOwn(states.a,'displaySupport')).toBe(false);
      expect(states.a.trend.color).toBe('#ff0000');
      expect(states.b).toEqual(peer);
      expect(Shared.undoManager.redo({tabId:'a'})).toBe(true);
      expect(Shared.undoManager.redo({tabId:'a'})).toBe(true);
      expect(states.a.displaySupport).toEqual({mode:'custom',minX:2,maxX:4});
      active=tabs[0];
      expect(commit(null)).toBe(true);
      expect(Object.hasOwn(states.a,'displaySupport')).toBe(false);
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(true);
      expect(states.a.displaySupport).toEqual({mode:'custom',minX:2,maxX:4});
      live=false;
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(false);
      expect(states.b).toEqual(peer);
      expect(states.a.trend.color).toBe('#ff0000');
    }finally{delete window.Main;}
  });

  test('global default and removal of explicit series overrides share one owner history entry',()=>{
    const {Shared}=window;
    const tabs=[{id:'a'},{id:'b'}];
    let active=tabs[0];
    const state={styles:{'plot:1':{errorBarWidth:2,errorBarColor:'#c00000'},'plot:2':{errorBarWidth:0}},
      defaults:{errorBarWidth:'1',uncertaintyBandTransparency:'80'}};
    const original=JSON.parse(JSON.stringify(state));
    window.Main={session:{workspaceState:{tabs,documentGeneration:1},getActiveTab:()=>active}};
    try{
      expect(Shared.styleUndo.commitOwnedStyleFields({
        tabId:'a',label:'Global error thickness',
        changes:{'plot:1':{errorBarWidth:undefined},'plot:2':{errorBarWidth:undefined}},
        defaultChanges:{errorBarWidth:'3'},
        isActive:()=>active===tabs[0],isLive:()=>true,
        readStyles:()=>state.styles,readDefaults:()=>state.defaults,
        writeStyles:(styles,defaults)=>{state.styles=styles;state.defaults=defaults;return true;}
      })).toBe(true);
      expect(state).toEqual({styles:{'plot:1':{errorBarColor:'#c00000'}},
        defaults:{errorBarWidth:'3',uncertaintyBandTransparency:'80'}});
      active=tabs[1];
      expect(Shared.undoManager.getTabHistoryInfo('a').stackLength).toBe(1);
      expect(Shared.undoManager.undo({tabId:'a'})).toBe(true);
      expect(state).toEqual(original);
      expect(Shared.undoManager.redo({tabId:'a'})).toBe(true);
      expect(state.defaults.errorBarWidth).toBe('3');
      expect(state.styles).toEqual({'plot:1':{errorBarColor:'#c00000'}});
    }finally{delete window.Main;}
  });


  function presentationFixture(){
    const tab = {id:'a',type:'scatter',userRevision:1,
      payload:{type:'scatter',data:[[1,17.99]],config:{fill:'#000000',stats:{p:0.2}}},
      layoutState:{workspace:{version:1,tableFraction:0.4},svgBox:{style:{width:'300px'}}}};
    const sibling = {id:'b',type:'scatter',payload:{type:'scatter',data:[[2,9]],config:{fill:'#222222'}}};
    let active = tab, token = 1, record = {revision:1};
    const live = {payload:tab.payload,layout:tab.layoutState};
    const release = jest.fn();
    const workspace = {
      applyLayoutState:jest.fn(value=>{live.layout=value;return true;}),
      draw:jest.fn()
    };
    const session = {
      workspaceState:{tabs:[tab,sibling],documentGeneration:1},
      getActiveTab:()=>active,linkedDatasetStore:{get:()=>record},
      commitTabPayload:jest.fn((owner,value,meta={})=>{
        owner.payload=value;
        if(Object.hasOwn(meta,'presentationLayout')) owner.layoutState=meta.presentationLayout;
        meta.installAcceptedOwner?.();
        owner.userRevision++;
        return true;
      }),
      commitTabLayout:jest.fn((owner,value)=>{owner.layoutState=value;owner.userRevision++;return true;})
    };
    window.Main = {session,components:{registry:{scatter:workspace}},
      domControls:{
        getActivationSequence:()=>token,isActivationCurrent:value=>value===token,
        applyWorkspacePayload:jest.fn((_workspace,value)=>{live.payload=value;return true;})
      }};
    window.Shared.componentLifecycle = {beginRestoreTransaction:jest.fn(()=>release)};
    return {tab,sibling,live,workspace,session,release,history:window.Shared.undoManager.presentation,
      manager:window.Shared.undoManager,controls:window.Main.domControls,
      activate(owner){active=owner;token++;},advanceSource(){record={revision:record.revision+1};}};
  }

  test.each([false,true])('authored appearance retains absent overrides and independent fields (nested=%s)',nested=>{
    const {tab,sibling,session,manager,activate}=presentationFixture();
    const field=nested?'labelStyles':'labelColors';
    const property=nested?'fill':null;
    let map={Dormant:nested?{fill:'#654321'}:'#654321'};
    tab.payload={...tab.payload,config:{...tab.payload.config,[field]:map}};
    const original=tab.payload,peer=sibling.payload;
    window.Shared.workspaceTabs={captureRuntimeState:jest.fn()};
    session.commitTabPayload.mockImplementation((owner,payload,meta)=>{
      owner.payload=payload;owner.userRevision++;meta.projectAcceptedOwner();return true;
    });
    const project=jest.fn(next=>{map=next;});
    const commit=value=>window.Shared.styleUndo.commitStyleMapValue({
      tab,field,key:'A',property,value,read:()=>map,project,isLive:()=>true,reason:'legend-color'
    });
    session.commitTabPayload.mockReturnValueOnce(false);
    expect(commit('#123456')).toBe(false);
    expect(project).not.toHaveBeenCalled();
    expect(tab.payload).toBe(original);
    expect(commit('#123456')).toBe(true);
    expect(map.A).toEqual(nested?{fill:'#123456'}:'#123456');
    expect(commit('#123456')).toBe(false);
    // Independent edits need not restore the whole appearance map.
    map={...map,B:nested?{fill:'#abcdef'}:'#abcdef',...(nested?{A:{...map.A,size:9}}:{})};
    tab.payload={...tab.payload,config:{...tab.payload.config,[field]:map}};
    const edited=map;
    activate(sibling);
    expect(manager.undo({tabId:tab.id})).toBe(true);
    const expected={Dormant:original.config[field].Dormant,B:edited.B,...(nested?{A:{size:9}}:{})};
    expect(map).toEqual(expected);
    expect(tab.payload.config[field]).toEqual(expected);
    expect(manager.redo({tabId:tab.id})).toBe(true);
    expect(map).toEqual(edited);
    expect(tab.payload.data).toBe(original.data);
    expect(sibling.payload).toBe(peer);
  });

  function groupedPresentationFixture(){
    require('../../js/shared/linkedDatasets.js');
    const api=window.Shared.linkedDatasets;
    const f=presentationFixture();
    const {tab,sibling,history,manager}=f;
    const ids=[10,11,12,13];
    const data=[['A','B','C',''],['Early','Early','Early',''],[1,2,3,'']];
    const config={tableFormat:'grouped',grouped:{replicatesPerGroup:1,groups:['A','B','C'],conditions:['Early']},
      colors:['#111111','#222222','#333333']};
    tab.type=sibling.type='box';
    tab.datasetId=sibling.datasetId='source';
    tab.payload={type:'box',data,config};
    manager.registerSharedScope('source',()=>[tab.id,sibling.id]);
    f.activate(sibling);
    const narrow={span:1,count:3,groups:['A','B','C'],conditions:['Early']};
    const wide={span:2,count:2,groups:['Group 1','C'],conditions:['Week 1','Week 2']};
    const project=(from,to)=>(source,detached)=>{
      const roles=api.groupedRoleIdentityTransform(
        api.groupedPhysicalAxes(ids,from.span,from.count).columns,
        api.groupedPhysicalAxes(ids,to.span,to.count).columns,detached?.get('roles'));
      const colors=roles.indexed(source.config.colors,'colors');
      for(let index=0;index<to.count;index++) if(!Object.hasOwn(colors,index)) colors[index]='#dddddd';
      return {payload:{...source,config:{...source.config,grouped:{replicatesPerGroup:to.span,
        groups:to.groups,conditions:to.conditions},colors}},detached:new Map([['roles',roles.detached]])};
    };
    const transition=(from,to)=>{
      const token={columns:new Map()};
      const apply=(first,last,admit=true)=>{
        const transform=project(first,last);
        const current=tab.payload;
        const planned=transform(current,token.columns.get(tab.id));
        const publish=history.prepareSourceRebase(tab,token,current,transform);
        expect(typeof publish).toBe('function');
        if(!admit) return false;
        tab.payload=planned.payload;
        token.columns.set(tab.id,planned.detached);
        publish();
        f.advanceSource();
        return true;
      };
      expect(apply(from,to,false)).toBe(false);
      expect(apply(from,to)).toBe(true);
      manager.record({tabId:tab.id,sharedScope:'source',label:'dimensions',sourceStructureHistory:token,
        undo:()=>apply(to,from),redo:()=>apply(from,to)});
      return token;
    };
    const edit=(index,color)=>{
      const beforePayload=tab.payload;
      const colors=beforePayload.config.colors.slice(); colors[index]=color;
      tab.payload={...beforePayload,config:{...beforePayload.config,colors}};
      expect(history.record({tab,beforePayload,afterPayload:tab.payload,label:'paint'})).toBe(true);
    };
    return {...f,narrow,wide,transition,edit,colors:()=>tab.payload.config.colors};
  }

  test('linked grouped appearance history rebases a surviving physical role even with unchanged columns',async()=>{
    const f=groupedPresentationFixture();
    f.edit(2,'#ff0000');
    f.transition(f.narrow,f.wide);
    expect(f.colors()).toEqual(['#dddddd','#ff0000']);
    // Undo source on peer; apply a new unrelated branch with the same layout.
    expect(f.manager.undo({tabId:f.sibling.id})).toBe(true);
    expect(f.colors()).toEqual(['#111111','#222222','#ff0000']);
    expect(await f.manager.undo({tabId:f.tab.id})).toBe(true);
    expect(f.colors()).toEqual(['#111111','#222222','#333333']);
    expect(await f.manager.redo({tabId:f.tab.id})).toBe(true);
    expect(f.manager.redo({tabId:f.sibling.id})).toBe(true);
    expect(f.colors()).toEqual(['#dddddd','#ff0000']);
  });

  test('prepared linked paint publishes history with the accepted physical role before source rebase', async () => {
    const f = groupedPresentationFixture();
    const {tab, sibling, session, history, manager} = f;
    const publications = [];
    let projected = f.colors();
    window.Shared.workspaceTabs = {captureRuntimeState: jest.fn()};
    f.activate(tab);
    const observe = phase => publications.push({
      phase, accepted: f.colors().slice(), projected: projected.slice(),
      pointer: manager.getTabHistoryInfo(tab.id).pointer
    });
    session.commitTabPayload.mockImplementation((owner, payload, meta = {}) => {
      owner.payload = payload;
      owner.userRevision++;
      meta.installAcceptedOwner?.();
      meta.projectAcceptedOwner?.();
      if(meta.projectAcceptedOwner) observe('document');
      return true;
    });
    const unsubscribe = manager.onChange(snapshot => {
      if(snapshot.reason === 'record') observe('history');
    });
    const next = ['#111111', '#222222', '#ff0000'];
    expect(history.commitOwnedConfigFields({
      tab, isLive: () => true, label: 'paint', scope: 'graph', reason: 'paint',
      read: () => projected, next, selectConfig: config => ({colors: config.colors}),
      configChange: {colors: next}, project: value => { projected = value; },
      sourceHistory: true, rebaseLinkedAppearance: true
    })).toBe(true);
    unsubscribe();
    expect(publications).toEqual([
      {phase: 'document', accepted: next, projected: next, pointer: 0},
      {phase: 'history', accepted: next, projected: next, pointer: 0}
    ]);
    f.activate(sibling);
    f.transition(f.narrow, f.wide);
    expect(f.colors()).toEqual(['#dddddd', '#ff0000']);
    expect(manager.undo({tabId: sibling.id})).toBe(true);
    expect(f.colors()).toEqual(next);
    expect(await manager.undo({tabId: tab.id})).toBe(true);
    expect(f.colors()).toEqual(['#111111', '#222222', '#333333']);
    expect(await manager.redo({tabId: tab.id})).toBe(true);
    expect(f.colors()).toEqual(next);
    expect(manager.redo({tabId: sibling.id})).toBe(true);
    expect(f.colors()).toEqual(['#dddddd', '#ff0000']);
  });

  test('undo of a dormant grouped role updates only the source command that can restore it',async()=>{
    const f=groupedPresentationFixture();
    const token=f.transition(f.narrow,f.wide);
    f.edit(0,'#ff0000');
    expect(f.manager.undo({tabId:f.sibling.id})).toBe(true);
    expect(f.colors()).toEqual(['#111111','#222222','#333333']);
    const retired=token.columns.get(f.tab.id).get('roles').get('colors');
    expect([...retired.values()]).toContain('#ff0000');
    expect(await f.manager.undo({tabId:f.tab.id})).toBe(true);
    expect(f.colors()).toEqual(['#111111','#222222','#333333']);
    expect([...token.columns.get(f.tab.id).get('roles').get('colors').values()]).toContain('#dddddd');
    expect(f.manager.redo({tabId:f.sibling.id})).toBe(true);
    expect(f.colors()).toEqual(['#dddddd','#333333']);
    expect(await f.manager.redo({tabId:f.tab.id})).toBe(true);
    expect(f.colors()).toEqual(['#ff0000','#333333']);
  });

  test('a second grouped repartition cannot resurrect a retired color from an equal endpoint layout',async()=>{
    const f=groupedPresentationFixture();
    f.edit(0,'#ff0000');
    f.transition(f.narrow,f.wide);
    f.transition(f.wide,f.narrow);
    expect(f.colors()).toEqual(['#dddddd','#dddddd','#333333']);
    expect(f.manager.undo({tabId:f.sibling.id})).toBe(true);
    expect(f.manager.undo({tabId:f.sibling.id})).toBe(true);
    expect(f.colors()).toEqual(['#ff0000','#222222','#333333']);
    expect(await f.manager.undo({tabId:f.tab.id})).toBe(true);
    expect(f.colors()).toEqual(['#111111','#222222','#333333']);
  });

  test.each([null, undefined])('title movement restores exact automatic position (%s)', original => {
    const f = presentationFixture();
    const { tab, sibling, session, manager } = f;
    const yLabel = { x: 2, y: 3, relX: 0.02, relY: 0.03 };
    tab.payload.config.labelPositions = { yLabel, ...(original === undefined ? {} : { xLabel: original }) };
    const before = JSON.parse(JSON.stringify(tab.payload.config.labelPositions));
    const peer = sibling.payload;
    let position = original;
    const next = { x: 10, y: 20, relX: 0.1, relY: 0.2 };
    window.Shared.workspaceTabs = { captureRuntimeState: jest.fn() };
    session.commitTabPayload.mockImplementation((owner, value, meta) => {
      owner.payload = value;
      meta.projectAcceptedOwner();
      owner.userRevision++;
      return true;
    });
    const commit = () => window.Shared.styleUndo.commitLabelPosition({
      tab, key: 'xLabel', value: next, read: () => position,
      project: value => { position = value; }, isLive: () => true
    });
    expect(commit()).toBe(true);
    expect(position).toEqual(next);
    expect(tab.payload.config.labelPositions).toEqual({ yLabel, xLabel: next });
    expect(commit()).toBe(false);
    f.activate(sibling);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(position).toBe(original);
    expect(tab.payload.config.labelPositions).toEqual(before);
    expect(manager.redo({ tabId: tab.id })).toBe(true);
    expect(position).toEqual(next);
    expect(tab.payload.config.labelPositions).toEqual({ yLabel, xLabel: next });
    expect(sibling.payload).toBe(peer);
  });

  test('style-owned title movement restores the exact style label position on its owner', () => {
    const f = presentationFixture();
    const { tab, sibling, session, manager } = f;
    tab.payload.style = { plotType: 'venn', labelPositions: { title: null } };
    const before = JSON.parse(JSON.stringify(tab.payload.style));
    const peer = sibling.payload;
    let position = null;
    const next = { mode: 'distance', reference: 'center', distancePx: 18 };
    window.Shared.workspaceTabs = { captureRuntimeState: jest.fn() };
    session.commitTabPayload.mockImplementation((owner, value, meta) => {
      owner.payload = value;
      meta.projectAcceptedOwner();
      owner.userRevision++;
      return true;
    });
    const commit = () => window.Shared.styleUndo.commitStyleLabelPosition({
      tab, key: 'title', value: next, read: () => position,
      project: value => { position = value; }, isLive: () => true
    });
    expect(commit()).toBe(true);
    expect(position).toEqual(next);
    expect(tab.payload.style).toEqual({ plotType: 'venn', labelPositions: { title: next } });
    expect(commit()).toBe(false);
    f.activate(sibling);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(position).toBeNull();
    expect(tab.payload.style).toEqual(before);
    expect(manager.redo({ tabId: tab.id })).toBe(true);
    expect(position).toEqual(next);
    expect(sibling.payload).toBe(peer);
  });

  test('legend occurrence edits replay one leaf on the inactive owner without restoring peer state',()=>{
    const f = presentationFixture();
    const {tab,sibling,session,manager} = f;
    require('../../js/shared/linkedDatasets.js');
    const model = require('../../js/shared/datasetPresentation.js').legendOccurrences;
    const key = col=>model.key({datasetId:JSON.stringify(['xy-source-dataset-v1','source','raw',[col]])});
    const a=key(1), b=key(2);
    let membership=null;
    const peer=sibling.payload;
    window.Shared.workspaceTabs={captureRuntimeState:jest.fn()};
    session.commitTabPayload.mockImplementation((owner,value,meta)=>{
      owner.payload=value;meta.projectAcceptedOwner();owner.userRevision++;return true;
    });
    const commit=(id,value,editable=true)=>window.Shared.styleUndo.commitLegendMembership({
      tab,id,value,read:()=>membership,project:value=>{membership=value;},isLive:()=>true,canEdit:()=>editable
    });
    expect(commit(a,'hidden',false)).toBe(false);
    expect(commit(a,'hidden')).toBe(true);
    // Independent accepted state must not be captured in this edit's history.
    membership={...membership,[b]:'absent'};
    tab.payload.config.legendMembership=membership;
    f.activate(sibling);
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(membership).toEqual({[b]:'absent'});
    expect(tab.payload.config.legendMembership).toEqual(membership);
    expect(manager.redo({tabId:tab.id})).toBe(true);
    expect(membership).toEqual({[a]:'hidden',[b]:'absent'});
    expect(sibling.payload).toBe(peer);
    f.activate(tab);
    expect(commit(a,null)).toBe(true);
    expect(membership).toEqual({[b]:'absent'});
    expect(commit(b,null)).toBe(true);
    expect(membership).toBeNull();
    expect(tab.payload.config).not.toHaveProperty('legendMembership');
  });

  // Exercise the existing prepared owner transaction with the two fields
  // of an axis-limit edit, before migrating any mounted control.
  function endpointFixture({ empty = false } = {}){
    const f = presentationFixture();
    const { tab, history, session } = f;
    const initialHint = { min: 200, max: 400, tickInterval: 50, tickStart: 200 };
    const initial = { limit: '', hint: empty ? null : initialHint };
    const initialPayload = { ...tab.payload, config: { ...tab.payload.config,
      axis: { tickIntervalY: 50, ...(empty ? {} : { autoRangeHintY: initialHint }) }
    } };
    tab.payload = empty ? null : initialPayload;
    let state = initial;
    let isLive = true;
    const selectConfig = config => ({
      ...(Object.hasOwn(config, 'yMin') ? { yMin: config.yMin } : {}),
      ...(Object.hasOwn(config.axis || {}, 'autoRangeHintY')
        ? { axis: { autoRangeHintY: config.axis.autoRangeHintY } } : {})
    });
    const captureInitialPayload = jest.fn(() => initialPayload);
    const project = jest.fn(value => {
      state = value;
    });
    const afterCommit = jest.fn();
    const capture = jest.fn();
    window.Shared.workspaceTabs = { captureRuntimeState: capture };
    const publications = [];
    session.commitTabPayload.mockImplementation((owner, value, meta) => {
      owner.payload = value;
      meta.projectAcceptedOwner();
      owner.userRevision++;
      publications.push({ state, config: selectConfig(owner.payload.config) });
      return true;
    });
    const edited = { limit: '250', hint: empty ? null : { ...initialHint, min: null } };
    const commit = () => history.commitOwnedConfigFields({
      tab, isLive: () => isLive, label: 'endpoint', scope: 'axis', reason: 'axis-edit',
      read: () => state, next: edited, selectConfig,
      configChange: { yMin: edited.limit, axis: { autoRangeHintY: edited.hint } },
      captureInitialPayload, project, afterCommit
    });
    return { ...f, initial, initialPayload, edited, commit, captureInitialPayload,
      project, afterCommit, capture, publications, selectConfig,
      read: () => state,
      setState(value){
        state = value;
      },
      retire(){
        isLive = false;
      }
    };
  }

  test.each([false, true])('prepared composite endpoint edit preserves sparse fields and inactive owner replay (empty=%s)', empty => {
    const f = endpointFixture({ empty });
    const { tab, sibling, manager, session, initial, edited, initialPayload, selectConfig } = f;
    const peer = sibling.payload;
    const revision = tab.userRevision;
    expect(f.commit()).toBe(true);
    expect(f.captureInitialPayload).toHaveBeenCalledTimes(empty ? 1 : 0);
    expect(f.read()).toEqual(edited);
    expect(selectConfig(tab.payload.config)).toEqual({ yMin: '250', axis: { autoRangeHintY: edited.hint } });
    expect(tab.payload.data).toBe(initialPayload.data);
    expect(tab.userRevision).toBe(revision + 1);
    expect(manager.getTabHistoryInfo(tab.id).stackLength).toBe(1);
    expect(f.commit()).toBe(false);
    expect(session.commitTabPayload).toHaveBeenCalledTimes(1);
    const newData = [[1, 23]];
    tab.payload = { ...tab.payload, data: newData, config: { ...tab.payload.config,
      stats: { p: 0.01 }, yMax: '450', axis: { ...tab.payload.config.axis, tickIntervalY: 25 }
    } };
    f.activate(sibling);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(f.read()).toEqual(initial);
    expect(selectConfig(tab.payload.config)).toEqual(selectConfig(initialPayload.config));
    expect(tab.payload.config.axis.tickIntervalY).toBe(25);
    expect(tab.payload.config.yMax).toBe('450');
    expect(tab.payload.config.stats).toEqual({ p: 0.01 });
    expect(tab.payload.data).toBe(newData);
    expect(sibling.payload).toBe(peer);
    expect(manager.redo({ tabId: tab.id })).toBe(true);
    expect(f.read()).toEqual(edited);
    expect(tab.payload.config.axis.tickIntervalY).toBe(25);
    expect(tab.payload.data).toBe(newData);
    expect(tab.userRevision).toBe(revision + 3);
    expect(f.capture).toHaveBeenCalledTimes(3);
    expect(f.afterCommit).toHaveBeenCalledTimes(3);
    expect(f.publications).toEqual([
      { state: edited, config: { yMin: '250', axis: { autoRangeHintY: edited.hint } } },
      { state: initial, config: selectConfig(initialPayload.config) },
      { state: edited, config: { yMin: '250', axis: { autoRangeHintY: edited.hint } } }
    ]);
  });

  test.each(['runtime', 'canonical', 'pending source', 'retired owner'])(
    'prepared composite endpoint history refuses %s conflicts without consuming history',
    conflict => {
      const f = endpointFixture();
      const { tab, manager, session } = f;
      expect(f.commit()).toBe(true);
      if (conflict === 'runtime') f.setState({ ...f.edited, limit: '275' });
      if (conflict === 'canonical') tab.payload = { ...tab.payload,
        config: { ...tab.payload.config, yMin: '275' } };
      if (conflict === 'pending source') tab.linkedDatasetProjectionPending = true;
      if (conflict === 'retired owner') f.retire();
      const before = { payload: tab.payload, state: f.read(), revision: tab.userRevision,
        history: manager.getTabHistoryInfo(tab.id) };
      expect(manager.undo({ tabId: tab.id })).toBe(false);
      expect(tab.payload).toBe(before.payload);
      expect(f.read()).toBe(before.state);
      expect(tab.userRevision).toBe(before.revision);
      expect(manager.getTabHistoryInfo(tab.id)).toEqual(before.history);
      expect(session.commitTabPayload).toHaveBeenCalledTimes(1);
      expect(f.afterCommit).toHaveBeenCalledTimes(1);
    }
  );

  test('prepared owner fields admit nested optional settings independent of insertion order', () => {
    const {tab, history, manager, session, sibling, activate} = presentationFixture();
    const before = {confidenceLevel:95,parameterConfidenceMethod:'profile-likelihood'};
    const after = {confidenceLevel:95,parameters:{Bottom:{fixed:true,value:0}},parameterConfidenceMethod:'profile-likelihood'};
    tab.payload = {...tab.payload,config:{...tab.payload.config,fitSpec:before}};
    let state = before;
    window.Shared.workspaceTabs = {captureRuntimeState:jest.fn()};
    session.commitTabPayload.mockImplementation((owner,payload,meta)=>{
      owner.payload=payload;
      owner.userRevision++;
      meta.projectAcceptedOwner();
      return true;
    });
    const peer = sibling.payload;
    expect(history.commitOwnedConfigFields({tab,isLive:()=>true,label:'fit',scope:'stats',reason:'fit',
      read:()=>state,next:after,selectConfig:config=>({fitSpec:config.fitSpec}),
      configChange:{fitSpec:after},project:value=>{state=value;}})).toBe(true);
    expect(tab.payload.config.fitSpec).toEqual(after);
    activate(sibling);
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(tab.payload.config.fitSpec).toEqual(before);
    expect(state).toEqual(before);
    expect(manager.redo({tabId:tab.id})).toBe(true);
    expect(tab.payload.config.fitSpec).toEqual(after);
    expect(state).toEqual(after);
    expect(sibling.payload).toBe(peer);
  });

  test('prepared owner fields replay selected metadata together with configuration', () => {
    const {tab, history, manager, session, sibling, activate} = presentationFixture();
    const inference={schemaVersion:1,alpha:0.05,targetFdr:0.05};
    tab.payload={...tab.payload,config:{...tab.payload.config,recipe:'ordinary'},meta:{unrelated:17}};
    let state={recipe:'ordinary',inference:null};
    const next={recipe:'native',inference};
    const project=jest.fn(value=>{state=value;});
    window.Shared.workspaceTabs={captureRuntimeState:jest.fn()};
    session.commitTabPayload.mockImplementation((owner,payload,meta)=>{
      owner.payload=payload;
      owner.userRevision++;
      meta.projectAcceptedOwner();
      return true;
    });
    const commit=()=>history.commitOwnedConfigFields({tab,isLive:()=>true,label:'recipe',scope:'stats',reason:'recipe',
      read:()=>state,next,selectConfig:config=>({recipe:config.recipe}),configChange:{recipe:'native'},
      selectMeta:meta=>Object.hasOwn(meta,'statsInference')?{statsInference:meta.statsInference}:{},
      metaChange:{statsInference:inference},project});
    session.commitTabPayload.mockReturnValueOnce(false);
    const before=tab.payload;
    expect(commit()).toBe(false);
    expect(tab.payload).toBe(before);
    expect(project).not.toHaveBeenCalled();
    expect(commit()).toBe(true);
    expect(tab.payload.meta).toEqual({unrelated:17,statsInference:inference});
    expect(state).toEqual(next);
    const peer=sibling.payload;
    tab.payload={...tab.payload,meta:{...tab.payload.meta,unrelated:23}};
    activate(sibling);
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(tab.payload.meta).toEqual({unrelated:23});
    expect(tab.payload.config.recipe).toBe('ordinary');
    expect(state).toEqual({recipe:'ordinary',inference:null});
    expect(manager.redo({tabId:tab.id})).toBe(true);
    expect(tab.payload.meta).toEqual({unrelated:23,statsInference:inference});
    expect(tab.payload.config.recipe).toBe('native');
    expect(state).toEqual(next);
    expect(sibling.payload).toBe(peer);
  });

  test('prepared owner fields replay root statistics without overwriting result fields or peers', () => {
    const {tab, history, manager, session, sibling, activate} = presentationFixture();
    tab.payload={...tab.payload,stats:{diffMethod:'delong',resultsModel:{auc:0.8}}};
    let state={method:'delong'};
    const project=jest.fn(value=>{state=value;});
    window.Shared.workspaceTabs={captureRuntimeState:jest.fn()};
    session.commitTabPayload.mockImplementation((owner,payload,meta)=>{
      owner.payload=payload;
      owner.userRevision++;
      meta.projectAcceptedOwner();
      return true;
    });
    const commit=()=>history.commitOwnedConfigFields({
      tab,isLive:()=>true,label:'method',scope:'stats',reason:'method',
      read:()=>state,next:{method:'bootstrap'},selectConfig:()=>({}),configChange:{},
      selectStats:stats=>({diffMethod:stats.diffMethod,...(Object.hasOwn(stats,'seed')?{seed:stats.seed}:{})}),
      statsChange:{diffMethod:'bootstrap',seed:42},project
    });
    session.commitTabPayload.mockReturnValueOnce(false);
    const before=tab.payload;
    expect(commit()).toBe(false);
    expect(tab.payload).toBe(before);
    expect(project).not.toHaveBeenCalled();
    expect(commit()).toBe(true);
    expect(tab.payload.stats).toEqual({diffMethod:'bootstrap',seed:42,resultsModel:{auc:0.8}});
    const peer=sibling.payload;
    tab.payload={...tab.payload,stats:{...tab.payload.stats,resultsModel:{auc:0.9}}};
    activate(sibling);
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(tab.payload.stats).toEqual({diffMethod:'delong',resultsModel:{auc:0.9}});
    expect(state).toEqual({method:'delong'});
    expect(manager.redo({tabId:tab.id})).toBe(true);
    expect(tab.payload.stats).toEqual({diffMethod:'bootstrap',seed:42,resultsModel:{auc:0.9}});
    expect(state).toEqual({method:'bootstrap'});
    expect(sibling.payload).toBe(peer);
  });

  test('prepared owner fields replay analysis settings without replacing independent results', () => {
    const {tab, history, manager, session, sibling, activate} = presentationFixture();
    tab.payload = {...tab.payload, analysis: {totalGenes: '100', goResult: ['A']}};
    let totalGenes = '100';
    const project = jest.fn(value => { totalGenes = value.totalGenes; });
    window.Shared.workspaceTabs = {captureRuntimeState: jest.fn()};
    session.commitTabPayload.mockImplementation((owner, payload, meta) => {
      owner.payload = payload;
      owner.userRevision++;
      meta.projectAcceptedOwner();
      return true;
    });
    const commit = () => history.commitOwnedConfigFields({
      tab, isLive: () => true, label: 'universe', scope: 'stats', reason: 'universe',
      read: () => ({totalGenes}), next: {totalGenes: '200'},
      selectConfig: () => ({}), configChange: {},
      selectAnalysis: analysis => ({totalGenes: analysis.totalGenes}),
      analysisChange: {totalGenes: '200'}, project
    });
    session.commitTabPayload.mockReturnValueOnce(false);
    const before = tab.payload;
    expect(commit()).toBe(false);
    expect(tab.payload).toBe(before);
    expect(project).not.toHaveBeenCalled();
    expect(commit()).toBe(true);
    expect(tab.payload.analysis).toEqual({totalGenes: '200', goResult: ['A']});
    const peer = sibling.payload;
    tab.payload = {...tab.payload, analysis: {...tab.payload.analysis, goResult: ['B']}};
    activate(sibling);
    expect(manager.undo({tabId: tab.id})).toBe(true);
    expect(tab.payload.analysis).toEqual({totalGenes: '100', goResult: ['B']});
    expect(totalGenes).toBe('100');
    expect(manager.redo({tabId: tab.id})).toBe(true);
    expect(tab.payload.analysis).toEqual({totalGenes: '200', goResult: ['B']});
    expect(totalGenes).toBe('200');
    expect(sibling.payload).toBe(peer);
  });

  test('prepared scientific publication exposes accepted history before notifying observers', () => {
    const {tab, history, manager, session, sibling, activate} = presentationFixture();
    tab.payload = {...tab.payload, config:{...tab.payload.config, method:'linear'}};
    let method = 'linear';
    let output = 'current';
    const publications = [];
    const observe = phase => publications.push({phase, method, output,
      accepted:tab.payload.config.method, pointer:manager.getTabHistoryInfo(tab.id).pointer});
    const unsubscribe = manager.onChange(snapshot => {
      if(snapshot.reason === 'record') observe('history');
    });
    window.Shared.workspaceTabs = {captureRuntimeState:jest.fn()};
    session.commitTabPayload.mockImplementation((owner,payload,meta)=>{
      owner.payload = payload;
      owner.userRevision++;
      meta.installAcceptedOwner?.();
      meta.projectAcceptedOwner();
      observe('document');
      return true;
    });
    const commit = () => history.commitOwnedConfigFields({
      tab,isLive:()=>true,label:'method',scope:'stats',reason:'method',scientificSettings:true,
      read:()=>({method}),next:{method:'quadratic'},selectConfig:config=>({method:config.method}),
      configChange:{method:'quadratic'},
      prepareCommit: payload => ({
        payload,
        install(){ output = 'stale'; },
        notify(){ observe('output'); }
      }),
      project: value => { method = value.method; }
    });
    session.commitTabPayload.mockReturnValueOnce(false);
    expect(commit()).toBe(false);
    expect(publications).toEqual([]);
    expect(manager.getTabHistoryInfo(tab.id).pointer).toBe(-1);
    expect(output).toBe('current');
    expect(commit()).toBe(true);
    activate(sibling);
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(manager.redo({tabId:tab.id})).toBe(true);
    unsubscribe();
    expect(publications).toEqual([
      {phase:'document',method:'quadratic',output:'stale',accepted:'quadratic',pointer:0},
      {phase:'history',method:'quadratic',output:'stale',accepted:'quadratic',pointer:0},
      {phase:'output',method:'quadratic',output:'stale',accepted:'quadratic',pointer:0},
      {phase:'document',method:'linear',output:'stale',accepted:'linear',pointer:-1},
      {phase:'output',method:'linear',output:'stale',accepted:'linear',pointer:-1},
      {phase:'document',method:'quadratic',output:'stale',accepted:'quadratic',pointer:0},
      {phase:'output',method:'quadratic',output:'stale',accepted:'quadratic',pointer:0}
    ]);
  });

  test('prepared first endpoint edit rejects a source revision change during baseline capture', () => {
    const f = endpointFixture({ empty: true });
    const { tab, manager, session } = f;
    tab.datasetId = 'source';
    const revision = tab.userRevision;
    const before = manager.getTabHistoryInfo(tab.id);
    f.captureInitialPayload.mockImplementation(() => {
      f.advanceSource();
      return f.initialPayload;
    });
    expect(f.commit()).toBe(false);
    expect(tab.payload).toBeNull();
    expect(f.read()).toEqual(f.initial);
    expect(tab.userRevision).toBe(revision);
    expect(manager.getTabHistoryInfo(tab.id)).toEqual(before);
    expect(session.commitTabPayload).not.toHaveBeenCalled();
    expect(f.project).not.toHaveBeenCalled();
    expect(f.afterCommit).not.toHaveBeenCalled();
  });

  function xyEndpointFixture({ duplicateAxisFields = false, logEnabled = false, originMode = 'lower' } = {}){
    const f = presentationFixture();
    const { tab, session } = f;
    require('../../js/shared/chartStyle.js');
    let state = {
      limit: '250', hint: { min: null, max: 400, tickInterval: 50, tickStart: 200 },
      logEnabled, originMode, includeZero: false
    };
    tab.payload.config = {
      ...tab.payload.config, yMin: state.limit,
      ...(logEnabled ? { logY: true } : {}),
      ...(originMode === 'zero' ? { includeZeroY: false, originMode } : {}),
      axis: {
        autoRangeHintY: state.hint, tickIntervalY: 50,
        ...(duplicateAxisFields ? { manualMinY: 250, ...(logEnabled ? { logEnabledY: true } : {}) } : {})
      }
    };
    window.Shared.workspaceTabs = { captureRuntimeState: jest.fn() };
    session.commitTabPayload.mockImplementation((owner, payload, meta) => {
      owner.payload = payload;
      meta.projectAcceptedOwner();
      owner.userRevision++;
      return true;
    });
    const commit = value => window.Shared.styleUndo.commitXYAxisEndpoint({
      tab, axis: 'y', endpoint: 'min', value, duplicateAxisFields,
      read: () => state, isLive: () => true,
      project(snapshot){
        state = { ...state, ...snapshot };
      }
    });
    return { ...f, commit, read: () => state, enableLog(){
      state = { ...state, logEnabled: true };
      tab.payload = { ...tab.payload, config: {
        ...tab.payload.config, logY: true,
        axis: { ...tab.payload.config.axis, ...(duplicateAxisFields ? { logEnabledY: true } : {}) }
      } };
    } };
  }

  test.each([false, true])('XY endpoint formatting is a no-op (duplicate=%s)', duplicateAxisFields => {
    const f = xyEndpointFixture({ duplicateAxisFields });
    const { tab, session, manager } = f;
    const before = tab.payload;
    const state = f.read();
    expect(f.commit('250.0')).toBe(false);
    expect(f.commit('2.5e2')).toBe(false);
    expect(tab.payload).toBe(before);
    expect(f.read()).toBe(state);
    expect(session.commitTabPayload).not.toHaveBeenCalled();
    expect(manager.getTabHistoryInfo(tab.id).stackLength).toBe(0);
  });

  test.each([false, true])('XY endpoint does not claim unchanged log fields (duplicate=%s)', duplicateAxisFields => {
    const f = xyEndpointFixture({ duplicateAxisFields });
    const { tab, manager } = f;
    const state = f.read();
    expect(f.commit('275')).toBe(true);
    expect(Object.hasOwn(tab.payload.config, 'logY')).toBe(false);
    expect(Object.hasOwn(tab.payload.config.axis, 'logEnabledY')).toBe(false);
    f.enableLog();
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(f.read()).toEqual({ ...state, logEnabled: true });
    expect(tab.payload.config.logY).toBe(true);
    if(duplicateAxisFields){
      expect(tab.payload.config.axis.manualMinY).toBe(250);
      expect(tab.payload.config.axis.logEnabledY).toBe(true);
    }
    expect(manager.redo({ tabId: tab.id })).toBe(true);
    expect(f.read().limit).toBe('275');
    expect(f.read().logEnabled).toBe(true);
    expect(tab.payload.config.logY).toBe(true);
    expect(manager.getTabHistoryInfo(tab.id).stackLength).toBe(1);
  });

  test('XY endpoint replay cannot restore a nonpositive bound onto a newly logarithmic axis', () => {
    const f = xyEndpointFixture();
    const { tab, manager } = f;
    expect(f.commit('0')).toBe(true);
    expect(f.commit('275')).toBe(true);
    f.enableLog();
    const before = tab.payload;
    const state = f.read();
    const history = manager.getTabHistoryInfo(tab.id);
    expect(manager.undo({ tabId: tab.id })).toBe(false);
    expect(tab.payload).toBe(before);
    expect(f.read()).toBe(state);
    expect(manager.getTabHistoryInfo(tab.id)).toEqual(history);
  });

  test.each([false, true])('XY endpoint owns a consequential log and zero-origin change (duplicate=%s)', duplicateAxisFields => {
    const f = xyEndpointFixture({ duplicateAxisFields, logEnabled: true, originMode: 'zero' });
    const { tab, manager } = f;
    const original = tab.payload.config;
    const initial = f.read();
    expect(f.commit('0')).toBe(true);
    const edited = tab.payload.config;
    expect(f.read()).toEqual({ ...initial, limit: '0', logEnabled: false, includeZero: true });
    expect(edited.logY).toBe(false);
    expect(edited.includeZeroY).toBe(true);
    if(duplicateAxisFields){
      expect(edited.axis.manualMinY).toBe(0);
      expect(edited.axis.logEnabledY).toBe(false);
    }
    expect(f.commit('-0')).toBe(false);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(f.read()).toEqual(initial);
    expect(tab.payload.config).toEqual(original);
    expect(manager.redo({ tabId: tab.id })).toBe(true);
    expect(tab.payload.config).toEqual(edited);
    expect(f.read().includeZero).toBe(true);
  });

  test.each([false, true])('prepared major spacing owns only the interval and saved spacing hint (nested=%s)', nested => {
    require('../../js/shared/chartStyle.js');
    const f = presentationFixture();
    const { tab, session, manager } = f;
    const hint = { min: 0, max: 400, tickInterval: 100, tickStart: 0 };
    const peer = { min: 1, max: 5, tickInterval: 1, tickStart: 1 };
    let state = { interval: null, hint };
    tab.payload.config = { ...tab.payload.config, yMin: '', yMax: '400', axis: nested
      ? { tickInterval: { x: 1, y: null }, autoRangeHint: { x: peer, y: hint } }
      : { tickIntervalX: 1, tickIntervalY: null, autoRangeHintX: peer, autoRangeHintY: hint } };
    const original = tab.payload;
    window.Shared.workspaceTabs = { captureRuntimeState: jest.fn() };
    session.commitTabPayload.mockImplementation((owner, payload, meta) => {
      owner.payload = payload;
      meta.projectAcceptedOwner();
      owner.userRevision++;
      return true;
    });
    const commit = value => window.Shared.styleUndo.commitAxisTickInterval({
      tab, axis: 'y', value, nested,
      read: () => state, isLive: () => true,
      project(snapshot){ state = snapshot; }
    });
    expect(commit(-1)).toBe(false);
    session.commitTabPayload.mockReturnValueOnce(false);
    expect(commit(25)).toBe(false);
    expect(tab.payload).toBe(original);
    expect(state).toEqual({ interval: null, hint });
    expect(commit(25)).toBe(true);
    const changed = { interval: 25, hint: { ...hint, tickInterval: null } };
    expect(state).toEqual(changed);
    expect(commit(25)).toBe(false);
    expect(commit(null)).toBe(true);
    expect(state).toEqual({ ...changed, interval: null });
    expect(commit(null)).toBe(false);
    const activePeer = f.sibling.payload;
    f.activate(f.sibling);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(state).toEqual(changed);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(state).toEqual({ interval: null, hint });
    expect(tab.payload.config).toEqual(original.config);
    expect(manager.redo({ tabId: tab.id })).toBe(true);
    expect(state).toEqual(changed);
    expect(f.sibling.payload).toBe(activePeer);
    expect(tab.payload.data).toBe(original.data);
    // A later independent bound projection is not part of tick history.
    const updatedHint = { ...changed.hint, min: 5 };
    state = { ...changed, hint: updatedHint };
    tab.payload = { ...tab.payload, config: { ...tab.payload.config, axis: {
      ...tab.payload.config.axis,
      ...(nested ? { autoRangeHint: { x: peer, y: updatedHint } } : { autoRangeHintY: updatedHint })
    } } };
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(state).toEqual({ interval: null, hint: { ...hint, min: 5 } });
    expect(nested ? tab.payload.config.axis.autoRangeHint.y : tab.payload.config.axis.autoRangeHintY)
      .toEqual({ ...hint, min: 5 });
  });

  test.each([false, true])('spacing-only observation is retired and restored as a whole (nested=%s)', nested => {
    require('../../js/shared/chartStyle.js');
    const f = presentationFixture();
    const { tab, session, manager } = f;
    const hint = { min: null, max: null, logBase: 0, tickInterval: 3, tickStart: 1 };
    const peerHint = { min: 0, max: 10, tickInterval: 2, tickStart: 0 };
    let state = { interval: null, hint };
    tab.payload.config = { ...tab.payload.config, yMin: '0', yMax: '10', axis: nested
      ? { tickInterval: { x: 2, y: null }, autoRangeHint: { x: peerHint, y: hint } }
      : { tickIntervalX: 2, tickIntervalY: null, autoRangeHintX: peerHint, autoRangeHintY: hint } };
    const original = tab.payload;
    window.Shared.workspaceTabs = { captureRuntimeState: jest.fn() };
    session.commitTabPayload.mockImplementation((owner, payload, meta) => {
      owner.payload = payload;
      meta.projectAcceptedOwner();
      owner.userRevision++;
      return true;
    });
    const commit = value => window.Shared.styleUndo.commitAxisTickInterval({
      tab, axis: 'y', value, nested,
      read: () => state, isLive: () => true,
      project(snapshot){ state = snapshot; }
    });
    session.commitTabPayload.mockReturnValueOnce(false);
    expect(commit(2)).toBe(false);
    expect(state).toEqual({ interval: null, hint });
    expect(tab.payload).toBe(original);
    expect(commit(null)).toBe(true);
    expect(state).toEqual({ interval: null, hint: null });
    expect(commit(null)).toBe(false);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(tab.payload.config).toEqual(original.config);
    expect(state).toEqual({ interval: null, hint });
    expect(commit(2)).toBe(true);
    expect(state).toEqual({ interval: 2, hint: null });
    expect(tab.payload.config.axis).toEqual(nested
      ? { tickInterval: { x: 2, y: 2 }, autoRangeHint: { x: peerHint, y: null } }
      : { tickIntervalX: 2, tickIntervalY: 2, autoRangeHintX: peerHint, autoRangeHintY: null });
    expect(tab.payload.config).toMatchObject({ yMin: '0', yMax: '10' });
    const sibling = f.sibling.payload;
    f.activate(f.sibling);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(state).toEqual({ interval: null, hint });
    expect(tab.payload.config).toEqual(original.config);
    expect(manager.redo({ tabId: tab.id })).toBe(true);
    expect(state).toEqual({ interval: 2, hint: null });
    expect(f.sibling.payload).toBe(sibling);
  });

  test('major spacing without a saved range does not manufacture hint fields', () => {
    const f = presentationFixture();
    const { tab, session, manager } = f;
    let interval = null;
    tab.payload.config = { ...tab.payload.config, axis: { tickIntervalY: null, tickIntervalX: 2 } };
    const original = tab.payload;
    window.Shared.workspaceTabs = { captureRuntimeState: jest.fn() };
    session.commitTabPayload.mockImplementation((owner, payload, meta) => {
      owner.payload = payload;
      meta.projectAcceptedOwner();
      return true;
    });
    expect(window.Shared.styleUndo.commitAxisTickInterval({
      tab, axis: 'y', value: 0.5,
      read: () => ({ interval }), isLive: () => true,
      project(snapshot){ interval = snapshot.interval; }
    })).toBe(true);
    expect(tab.payload.config.axis).toEqual({ tickIntervalY: 0.5, tickIntervalX: 2 });
    expect(interval).toBe(0.5);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(tab.payload.config).toEqual(original.config);
    expect(interval).toBeNull();
  });

  test.each([false, true])('prepared signed origin preserves independent interval and bounds (nested=%s)', nested => {
    const f = presentationFixture();
    const { tab, session, manager } = f;
    const hint = { min: null, max: null, logBase: 0, tickInterval: 3, tickStart: 1 };
    let state = { origin: null, interval: null, hint };
    tab.payload.config = { ...tab.payload.config, yMin: '0', yMax: '10', axis: nested
      ? { tickStart: { x: 7, y: null }, tickInterval: { x: 2, y: null }, autoRangeHint: { y: hint } }
      : { tickStartX: 7, tickStartY: null, tickIntervalX: 2, tickIntervalY: null, autoRangeHintY: hint } };
    const original = tab.payload;
    window.Shared.workspaceTabs = { captureRuntimeState: jest.fn() };
    session.commitTabPayload.mockImplementation((owner, payload, meta) => {
      owner.payload = payload;
      meta.projectAcceptedOwner();
      return true;
    });
    const commit = value => window.Shared.styleUndo.commitAxisTickSetting({
      tab, axis: 'y', value, nested, setting: 'origin',
      read: () => state, isLive: () => true,
      project(snapshot){ state = snapshot; }
    });
    session.commitTabPayload.mockReturnValueOnce(false);
    expect(commit(-2)).toBe(false);
    expect(tab.payload).toBe(original);
    expect(commit(-2)).toBe(true);
    const edited = { origin: -2, interval: null, hint: { ...hint, tickStart: null } };
    expect(state).toEqual(edited);
    expect(commit(-2)).toBe(false);
    expect(commit(0)).toBe(true);
    expect(state.origin).toBe(0);
    const sibling = f.sibling.payload;
    f.activate(f.sibling);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(state).toEqual(edited);
    expect(manager.undo({ tabId: tab.id })).toBe(true);
    expect(state).toEqual({ origin: null, interval: null, hint });
    expect(tab.payload.config).toEqual(original.config);
    expect(manager.redo({ tabId: tab.id })).toBe(true);
    expect(state).toEqual(edited);
    expect(f.sibling.payload).toBe(sibling);
  });

  test.each([false,true])('automatic origin policy owns only the alignment preference (nested=%s)',nested=>{
    require('../../js/shared/chartStyle.js');
    const f=presentationFixture();
    const {tab,session,manager}=f;
    const hint={min:null,max:null,logBase:0,tickInterval:5,tickStart:3};
    let state={tickOriginPolicy:null,origin:null,interval:5,hint};
    tab.payload.config={...tab.payload.config,yMin:'3',yMax:'18',axis:nested
      ?{tickStart:{x:1,y:null},tickInterval:{y:5},autoRangeHint:{y:hint}}
      :{tickStartX:1,tickStartY:null,tickIntervalY:5,autoRangeHintY:hint}};
    const original=tab.payload;
    window.Shared.workspaceTabs={captureRuntimeState:jest.fn()};
    session.commitTabPayload.mockImplementation((owner,payload,meta)=>{
      owner.payload=payload;
      meta.projectAcceptedOwner();
      return true;
    });
    const commit=value=>window.Shared.styleUndo.commitAxisTickSetting({
      tab,axis:'y',value,nested,setting:'tickOriginPolicy',
      read:()=>state,isLive:()=>true,project(snapshot){state=snapshot;}
    });
    session.commitTabPayload.mockReturnValueOnce(false);
    expect(commit('zero')).toBe(false);
    expect(tab.payload).toBe(original);
    expect(commit('invalid')).toBe(false);
    expect(commit('zero')).toBe(true);
    const zero=tab.payload;
    expect(zero.config.axis).toEqual({...original.config.axis,...(nested
      ?{tickOriginPolicy:{y:'zero'}}:{tickOriginPolicyY:'zero'})});
    expect(commit('zero')).toBe(false);
    expect(commit('frame')).toBe(true);
    expect(commit(null)).toBe(true);
    expect(tab.payload.config).toEqual(original.config);
    const peer=f.sibling.payload;
    f.activate(f.sibling);
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(state.tickOriginPolicy).toBe('frame');
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(tab.payload.config).toEqual(zero.config);
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(tab.payload.config).toEqual(original.config);
    expect(state).toEqual({tickOriginPolicy:null,origin:null,interval:5,hint});
    expect(manager.redo({tabId:tab.id})).toBe(true);
    expect(tab.payload.config).toEqual(zero.config);
    expect(f.sibling.payload).toBe(peer);
  });

  test.each([false, true])('minor tick commands own independent fields and refuse unsafe publication (nested=%s)', nested => {
    require('../../js/shared/chartStyle.js');
    const f = presentationFixture();
    const {tab, session, manager} = f;
    const initial = {minorTicks:false, minorTickSubdivisions:3, minorTickSpacing:null, tickInterval:10};
    let state = {...initial};
    const axis = Object.fromEntries(Object.entries(initial).map(([field,value]) =>
      nested ? [field,{x:value,y:value}] : [field+'Y',value]));
    tab.payload.config = {...tab.payload.config,axis};
    const original = tab.payload;
    window.Shared.workspaceTabs = {captureRuntimeState:jest.fn()};
    session.commitTabPayload.mockImplementation((owner,payload,meta)=>{
      owner.payload=payload;
      meta.projectAcceptedOwner();
      return true;
    });
    const commit = (setting,value) => window.Shared.styleUndo.commitAxisTickSetting({
      tab,axis:'y',value,setting,nested,read:()=>state,isLive:()=>true,
      project(snapshot){state=snapshot;}
    });
    session.commitTabPayload.mockReturnValueOnce(false);
    expect(commit('minorTicks',true)).toBe(false);
    expect(tab.payload).toBe(original);
    expect(state).toEqual(initial);
    expect(commit('minorTickSubdivisions',10)).toBe(false);
    expect(commit('minorTickSpacing','invalid')).toBe(false);
    expect(commit('minorTicks',true)).toBe(true);
    expect(commit('minorTickSubdivisions',8)).toBe(true);
    expect(commit('minorTickSpacing','equal')).toBe(true);
    expect(commit('minorTickSpacing','equal')).toBe(false);
    const edited = {...initial,minorTicks:true,minorTickSubdivisions:8,minorTickSpacing:'equal'};
    expect(state).toEqual(edited);
    const peer = f.sibling.payload;
    f.activate(f.sibling);
    state={...state,tickInterval:25};
    tab.payload={...tab.payload,config:{...tab.payload.config,axis:{...tab.payload.config.axis,
      ...(nested?{tickInterval:{x:10,y:25}}:{tickIntervalY:25})}}};
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(state).toEqual({...edited,tickInterval:25,minorTickSpacing:null});
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(manager.undo({tabId:tab.id})).toBe(true);
    expect(state).toEqual({...initial,tickInterval:25});
    for(let i=0;i<3;i++) expect(manager.redo({tabId:tab.id})).toBe(true);
    expect(state).toEqual({...edited,tickInterval:25});
    expect(f.sibling.payload).toBe(peer);
    expect(tab.payload.data).toBe(original.data);
  });

  test('major tick length is a prepared independent owner command with exact fractional, zero and automatic history', () => {
    require('../../js/shared/chartStyle.js');
    const f = presentationFixture();
    const {tab,session,manager} = f;
    const initial = {majorTickLength:7.2,minorTickLengthPercent:100*22/45};
    let state = {...initial};
    tab.payload.config = {...tab.payload.config,axis:{majorTickLengthX:11,majorTickLengthY:7.2,
      minorTickLengthPercentY:initial.minorTickLengthPercent,tickIntervalY:5}};
    const original = tab.payload;
    window.Shared.workspaceTabs = {captureRuntimeState:jest.fn()};
    session.commitTabPayload.mockImplementation((owner,payload,meta)=>{
      owner.payload=payload;
      meta.projectAcceptedOwner();
      return true;
    });
    const commit = value => window.Shared.styleUndo.commitAxisTickSetting({
      tab,axis:'y',value,setting:'majorTickLength',read:()=>state,isLive:()=>true,
      project(snapshot){state=snapshot;}
    });
    session.commitTabPayload.mockReturnValueOnce(false);
    expect(commit(9.6)).toBe(false);
    expect(tab.payload).toBe(original);
    for(const invalid of [-1,101,NaN,'9.6']) expect(commit(invalid)).toBe(false);
    expect(commit(9.6)).toBe(true);
    expect(commit(9.6)).toBe(false);
    expect(commit(0)).toBe(true);
    expect(commit(null)).toBe(true);
    expect(tab.payload.config.axis.majorTickLengthY).toBeNull();
    const peer = f.sibling.payload;
    f.activate(f.sibling);
    for(const value of [0,9.6,7.2]){
      expect(manager.undo({tabId:tab.id})).toBe(true);
      expect(state.majorTickLength).toBe(value);
      expect(tab.payload.config.axis.majorTickLengthY).toBe(value);
    }
    expect(tab.payload.config).toEqual(original.config);
    for(const value of [9.6,0,null]){
      expect(manager.redo({tabId:tab.id})).toBe(true);
      expect(state.majorTickLength).toBe(value);
      expect(tab.payload.config.axis.majorTickLengthY).toBe(value);
    }
    expect(state.minorTickLengthPercent).toBe(initial.minorTickLengthPercent);
    expect(f.sibling.payload).toBe(peer);
    expect(tab.payload.data).toBe(original.data);
  });

  test('presentation history changes only compiler-owned fields on current data and results', async ()=>{
    const f=presentationFixture(),{tab,history,manager,controls}=f;
    const before=tab.payload;
    const after={...before,config:{...before.config,fill:'#e74c3c',labelColors:{A:'#123456'}}};
    tab.payload=after;
    expect(history.record({tab,beforePayload:before,afterPayload:after,label:'appearance'})).toBe(true);
    tab.payload={...after,data:[[1,140.99]],config:{...after.config,stats:{p:0.01},borderWidth:3}};
    const source=tab.payload.data;
    const results=tab.payload.config.stats;
    expect(await manager.undo({tabId:tab.id})).toBe(true);
    expect(tab.payload.data).toBe(source);
    expect(tab.payload.config.stats).toBe(results);
    expect(tab.payload.config).toEqual({fill:'#000000',stats:{p:0.01},borderWidth:3});
    expect(controls.applyWorkspacePayload).toHaveBeenLastCalledWith(f.workspace,expect.any(Object),
      expect.objectContaining({tabId:tab.id,styleOnly:true,skipDataLoad:true}));
    expect(await manager.redo({tabId:tab.id})).toBe(true);
    expect(tab.payload.config).toEqual({fill:'#e74c3c',labelColors:{A:'#123456'},stats:{p:0.01},borderWidth:3});
    expect(tab.payload.data).toBe(source);
    expect(f.sibling.payload.data).toEqual([[2,9]]);
  });

  test('history records accepted field types and excludes unrelated live changes', async ()=>{
    const {tab,history,manager}=presentationFixture();
    const before={...tab.payload,config:{...tab.payload.config,fontSize:'12',labelColors:{A:'#123456'}}};
    const planned={...before,config:{...before.config,fontSize:7,labelColors:{}}};
    const accepted={...planned,config:{...planned.config,fontSize:'7',stats:{p:0.01}}};
    tab.payload=accepted;
    expect(history.record({tab,beforePayload:before,afterPayload:planned,label:'publication'})).toBe(true);
    expect(await manager.undo({tabId:tab.id})).toBe(true);
    expect(tab.payload.config).toEqual({...before.config,stats:{p:0.01}});
    expect(await manager.redo({tabId:tab.id})).toBe(true);
    expect(tab.payload.config).toEqual(accepted.config);
  });

  test('cancellation restores provisional style on the same current owner', async ()=>{
    const {tab,history,controls,live,session,release}=presentationFixture();
    const before=tab.payload;
    const candidate={...before,config:{...before.config,fill:'#e74c3c'}};
    let current=true, finish;
    controls.applyWorkspacePayload.mockImplementationOnce((_workspace,value)=>{
      live.payload=value;
      return new Promise(resolve=>{finish=resolve;});
    });
    const pending=history.commit(tab,candidate,undefined,{isCurrent:()=>current});
    current=false;
    finish(true);
    expect(await pending).toBe(false);
    expect(live.payload).toEqual(before);
    expect(tab.payload).toBe(before);
    expect(session.commitTabPayload).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('inactive panel history applies only the chosen layout fields without live projection', async ()=>{
    const f=presentationFixture(),{tab,history,manager}=f;
    const before={workspace:tab.layoutState.workspace},after={workspace:{version:1,tableFraction:0.7}};
    tab.layoutState={...tab.layoutState,...after};
    expect(history.record({tab,beforeLayout:before,afterLayout:after,label:'panel'})).toBe(true);
    tab.layoutState={...tab.layoutState,svgBox:{style:{width:'400px'}}};
    const payload=tab.payload;
    f.activate(f.sibling);
    expect(await manager.undo({tabId:tab.id})).toBe(true);
    expect(tab.layoutState).toEqual({...before,svgBox:{style:{width:'400px'}}});
    expect(tab.payload).toBe(payload);
    expect(f.controls.applyWorkspacePayload).not.toHaveBeenCalled();
    expect(f.workspace.applyLayoutState).not.toHaveBeenCalled();
    expect(f.workspace.draw).not.toHaveBeenCalled();
  });

  test('a refused layout after provisional style projection restores the current live presentation', async ()=>{
    const f=presentationFixture(),{tab,history,workspace,live,session}=f;
    const original=tab.payload,layout=tab.layoutState;
    const candidate={...original,config:{...original.config,fill:'#e74c3c'}};
    workspace.applyLayoutState.mockImplementationOnce(()=>false);
    expect(await history.commit(tab,candidate,{...layout,workspace:{version:1,tableFraction:0.7}})).toBe(false);
    expect(live.payload).toEqual(original);
    expect(live.layout).toEqual(layout);
    expect(tab.payload).toBe(original);
    expect(tab.layoutState).toBe(layout);
    expect(session.commitTabPayload).not.toHaveBeenCalled();
    expect(session.commitTabLayout).not.toHaveBeenCalled();
    expect(f.release).toHaveBeenCalledTimes(1);
    expect(workspace.draw).not.toHaveBeenCalled();
  });

  test.each(['owner switch','new source revision','same owner supersession'])('late presentation completion refuses %s', async reason=>{
    const f=presentationFixture(),{tab,history,session,controls,workspace}=f;
    tab.datasetId='source';
    let finish;
    controls.applyWorkspacePayload.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const pending=history.commit(tab,{...tab.payload,config:{...tab.payload.config,fill:'#e74c3c'}},
      {...tab.layoutState,workspace:{version:1,tableFraction:0.7}});
    if(reason==='owner switch') f.activate(f.sibling);
    else if(reason==='new source revision') f.advanceSource();
    else tab.payload={...tab.payload,config:{...tab.payload.config,fill:'#112233'}};
    finish(true);
    expect(await pending).toBe(false);
    expect(session.commitTabPayload).not.toHaveBeenCalled();
    expect(session.commitTabLayout).not.toHaveBeenCalled();
    expect(workspace.applyLayoutState).not.toHaveBeenCalled();
    expect(workspace.draw).not.toHaveBeenCalled();
    expect(f.release).toHaveBeenCalledTimes(1);
  });

  test.each(['payload','layout','both'])('active canonical publication refusal restores the provisional %s', async mode=>{
    const f=presentationFixture(),{tab,history,live,workspace,session,release}=f;
    const before=tab.payload, layout=tab.layoutState, revision=tab.userRevision;
    const candidate=mode==='layout' ? undefined : {...before,config:{...before.config,fill:'#e74c3c'}};
    const nextLayout=mode==='payload' ? undefined : {...layout,workspace:{version:1,tableFraction:0.7}};
    const commit=mode==='layout' ? session.commitTabLayout : session.commitTabPayload;
    commit.mockReturnValueOnce(false);
    expect(await history.commit(tab,candidate,nextLayout)).toBe(false);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(tab.payload).toBe(before);
    expect(tab.layoutState).toBe(layout);
    expect(tab.userRevision).toBe(revision);
    expect(live).toEqual({payload:before,layout});
    expect(workspace.draw).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  test('active combined presentation and replay publish exactly one accepted revision', async ()=>{
    const f=presentationFixture(),{tab,history,manager,live,session}=f;
    const before=tab.payload, layout=tab.layoutState, revision=tab.userRevision;
    const candidate={...before,config:{...before.config,fill:'#e74c3c'}};
    const nextLayout={...layout,workspace:{version:1,tableFraction:0.7}};
    expect(await history.commit(tab,candidate,nextLayout)).toBe(true);
    expect(history.record({tab,beforePayload:before,afterPayload:candidate,
      beforeLayout:layout,afterLayout:nextLayout,label:'joint presentation'})).toBe(true);
    expect(tab.userRevision).toBe(revision+1);
    expect(live).toEqual({payload:candidate,layout:nextLayout});
    expect(await manager.undo({tabId:tab.id})).toBe(true);
    expect(tab.payload).toEqual(before);
    expect(tab.layoutState).toEqual(layout);
    expect(live).toEqual({payload:before,layout});
    expect(tab.userRevision).toBe(revision+2);
    expect(await manager.redo({tabId:tab.id})).toBe(true);
    expect(tab.payload).toEqual(candidate);
    expect(tab.layoutState).toEqual(nextLayout);
    expect(tab.userRevision).toBe(revision+3);
    expect(session.commitTabPayload).toHaveBeenCalledTimes(3);
    expect(session.commitTabLayout).not.toHaveBeenCalled();
  });

  test('a refused replay leaves the history pointer and canonical owner unchanged', async ()=>{
    const f=presentationFixture(),{tab,history,manager}=f;
    const before=tab.payload,after={...before,config:{...before.config,fill:'#e74c3c'}};
    tab.payload=after;
    expect(history.record({tab,beforePayload:before,afterPayload:after,label:'appearance'})).toBe(true);
    const pointer=manager.getTabHistoryInfo(tab.id).pointer;
    f.controls.applyWorkspacePayload.mockReturnValueOnce(false);
    expect(await manager.undo({tabId:tab.id})).toBe(false);
    expect(manager.getTabHistoryInfo(tab.id).pointer).toBe(pointer);
    expect(tab.payload).toBe(after);
  });
});
