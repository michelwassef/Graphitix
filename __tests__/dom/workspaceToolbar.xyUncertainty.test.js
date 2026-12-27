'use strict';
require('../../js/shared/datasetPresentation.js');
require('../../js/shared/workspaceToolbar.js');

test('regression interval controls retain independent scoped paint',()=>{
  const host=document.createElement('div');document.body.appendChild(host);
  const owner={tabId:'interval-test'};
  const styles={trend:{color:'#112233',thickness:2,transparency:0,pattern:'solid'},
    confidence:{color:'#223344',thickness:0,transparency:85,pattern:'solid'}};
  const changes=jest.fn((scope,patch)=>Object.assign(styles[scope],patch));
  let selection='trend',active=true;
  const config={owner,key:'line',isLive:()=>active,options:()=>[
    {value:'global',label:'Global'},{value:'trend',label:'Trend'},
    {value:'confidence',label:'Confidence'}],scope:()=>selection,setScope:value=>{selection=value;},
    readStyle:scope=>styles[scope],labels:scope=>({interval:scope==='confidence',
      colorLabel:'Style',thicknessLabel:'Thickness',patternLabel:'Pattern',transparencyLabel:'Transparency'}),
    commit:changes};
  try{
    expect(window.Shared.workspaceToolbar.syncXYRegressionOverlayPanel(host,config)).toBe(true);
    const get=label=>host.querySelector('[aria-label="'+label+'"]');
    const change=(node,value)=>{node.value=value;node.dispatchEvent(new Event('change'));};
    expect(get('Interval boundary geometry').closest('label').hidden).toBe(true);
    change(get('Regression overlay scope'),'confidence');
    expect(get('Interval boundary geometry').closest('label').hidden).toBe(false);
    change(get('Interval boundary geometry'),'curves');
    expect(styles.confidence).toMatchObject({boundaryMode:'curves',boundaryVisible:true,thickness:1});
    change(get('Boundary transparency'),'30');
    expect(styles.confidence.boundaryTransparency).toBe(30);
    get('Show interval fill').click();
    expect(styles.confidence.fillVisible).toBe(false);
    change(get('Interval boundary geometry'),'off');
    expect(styles.confidence).toMatchObject({boundaryMode:'curves',boundaryVisible:false,thickness:1});
    change(get('Boundary transparency'),'');
    expect(styles.confidence.boundaryTransparency).toBeNull();
    expect(styles.trend).toEqual({color:'#112233',thickness:2,transparency:0,pattern:'solid'});
    const count=changes.mock.calls.length;active=false;
    change(get('Interval boundary geometry'),'curves');
    expect(changes).toHaveBeenCalledTimes(count);
  }finally{host.remove();}
});

describe('XY uncertainty appearance target ownership', () => {
  let previousMain;
  beforeEach(() => {
    previousMain = window.Main;
    window.Main = { session: { getActiveTab: () => ({ id: 'tab-a' }) } };
  });
  afterEach(() => { window.Main = previousMain; });

  test('global edits affect only the selected uncertainty role, including default resets', () => {
    const owner = { tabId: 'tab-a' };
    const component = { getXYUncertaintyControlModel: () => ({ showMetric: true }) };
    const entries = [
      { key: 'bars-a', role: 'bars' }, { key: 'band-b', role: 'band' },
      { key: 'hidden-c', role: 'none' }, { key: 'bars-d', role: 'bars' }
    ];
    const change = jest.fn(() => true);
    window.Shared.workspaceToolbar.bindXYUncertaintyAppearance(component, 'line', {
      resolveSession: id => id === owner.tabId ? owner : null, entries: () => entries, change
    });
    expect(component.setXYUncertaintyAppearance('tab-a', 'global', 'bars', 'errorBarWidth', 3)).toBe(true);
    expect(change).toHaveBeenLastCalledWith(owner, {
      'bars-a': { errorBarWidth: undefined }, 'bars-d': { errorBarWidth: undefined }
    }, { errorBarWidth: '3' }, 'Error bar style');
    expect(component.setXYUncertaintyAppearance('tab-a', 'global', 'band', 'uncertaintyBandColor', '#aa0000')).toBe(true);
    expect(change).toHaveBeenLastCalledWith(owner, { 'band-b': { uncertaintyBandColor: '#aa0000' } }, {}, 'Uncertainty band style');
    expect(component.setXYUncertaintyAppearance('tab-a', 'band-b', 'bars', 'errorBarColor', '#aa0000')).toBe(false);
    expect(change).toHaveBeenCalledTimes(2);
  });
});

describe('XY uncertainty semantic target ownership',()=>{
  let previousMain;
  beforeEach(()=>{
    previousMain=window.Main;
    window.Main={session:{getActiveTab:()=>({id:'tab-a'})}};
  });
  afterEach(()=>{window.Main=previousMain;});

  test('per-dataset display, metric and confidence use the selected owner series',()=>{
    const owner={tabId:'tab-a',state:{}};
    const component={};
    const entry={key:'physical-dataset-a',label:'Control',display:'bars',metric:'sd',confidenceLevel:0.95,
      displayOverride:null,metricOverride:null,confidenceOverride:null,configurableConfidence:true,
      displayOptions:[{value:'bars',label:'Error bars'},{value:'none',label:'No uncertainty'}],
      metricOptions:[{value:'sd',label:'SD'},{value:'sem',label:'SEM'},{value:'ci',label:'Confidence interval'}]};
    const change=jest.fn(()=>true),changeSeries=jest.fn(()=>true);
    window.Shared.workspaceToolbar.bindXYUncertaintyOwner(component,'scatter',{
      resolveSession:id=>id===owner.tabId?owner:null,
      available:()=>true,
      allowIndividual:()=>false,
      capture:()=>({uncertaintyDisplay:'bars',uncertaintyMetric:'sd',prismDatasetPresentation:[]}),
      change,series:()=>[entry],changeSeries
    });
    const selected=component.getXYUncertaintyControlModel('tab-a',entry.key);
    expect(selected.displayOptions[0]).toMatchObject({value:'inherit',label:'Inherit (bars)'});
    expect(selected.metricOptions[0]).toMatchObject({value:'inherit',label:'Inherit (sd)'});
    expect(component.setXYUncertaintyControls('tab-a',{
      datasetKey:entry.key,uncertaintyDisplay:'none',uncertaintyMetric:'ci',confidenceLevel:0.9
    })).toBe(true);
    expect(changeSeries).toHaveBeenCalledWith(owner,entry.key,{
      uncertaintyDisplay:'none',uncertaintyMetric:'ci',confidenceLevel:0.9
    });
    expect(component.setXYUncertaintyControls('tab-a',{
      datasetKey:entry.key,uncertaintyMetric:'mixed'
    })).toBe(false);
    window.Main.session.getActiveTab=()=>({id:'tab-b'});
    expect(component.setXYUncertaintyControls('tab-a',{
      datasetKey:entry.key,uncertaintyDisplay:'bars'
    })).toBe(false);
    expect(change).not.toHaveBeenCalled();
    expect(changeSeries).toHaveBeenCalledTimes(1);
  });
});
