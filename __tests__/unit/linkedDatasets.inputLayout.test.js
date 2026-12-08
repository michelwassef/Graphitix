'use strict';
const assert = require('node:assert/strict');
const api = require('../../js/shared/linkedDatasets.js');

test('same-type links retain source input structure but never graph styles or results', () => {
  const layouts = {
    box: {tableFormat:'grouped', grouped:{replicatesPerGroup:2, groups:['A'], conditions:['C','T'], colors:['red']}},
    pca: {tableFormat:'grouped', grouped:{replicatesPerGroup:2, names:['A'], sampleLabels:['a','b'], colors:['red']}},
    line: {viewMode:'2d', tableFormat:'grouped', replicates:2, groupLabels:['A'], xColumnFormat:'duration'},
    scatter: {viewMode:'2d', graphType:'scatter', tableFormat:'grouped', replicates:2, xReplicates:true, groupLabels:['A'], xColumnFormat:'duration'},
    heatmap: {},
    hist: {},
    surface: {axisMap:{x:2,y:0,z:1}}
  };
  for(const [type, layout] of Object.entries(layouts)){
    const source = {type,data:[['A','B'],[1,2]],config:{...layout,colorScheme:'source',stats:{result:1}},stats:{old:1}};
    const defaults = {type,data:[['X'],[0]],config:{tableFormat:'single',colorScheme:'target'},dataViews:{},activeDataViewId:'raw'};
    const result = api.prepareLinkedTargetPayload(source, defaults);
    for(const key of Object.keys(layout)) {
      if(key === 'grouped'){
        const {colors, ...expected} = layout.grouped;
        assert.deepEqual(result.config.grouped, expected);
        assert.notEqual(result.config.grouped, source.config.grouped);
      }else {
        assert.deepEqual(result.config[key], layout[key]);
        if(typeof layout[key] === 'object') assert.notEqual(result.config[key], source.config[key]);
      }
    }
    assert.equal(result.config.colorScheme, 'target');
    assert.equal(result.config.stats, undefined);
    assert.equal(result.stats, undefined);
    assert.equal(result.dataViews, undefined);
    assert.equal(result.activeDataViewId, undefined);
    assert.deepEqual(result.data, source.data);
    result.data[1][0] = 100;
    assert.equal(source.data[1][0], 1);
    assert.equal(defaults.config.tableFormat, 'single');
  }
});

test('cross-component linking admits only existing compatible raw layouts', () => {
  const source = {type:'box',data:[['A'],[1]],config:{tableFormat:'single'}};
  assert.equal(api.canLinkPayload(source,'heatmap'),true);
  assert.equal(api.canLinkPayload({...source,config:{tableFormat:'grouped'}},'heatmap'),false);
  assert.equal(api.canLinkPayload({...source,type:'heatmap'},'box'),true);
  assert.equal(api.canLinkPayload(source,'scatter'),false);
  assert.throws(() => api.prepareLinkedTargetPayload({...source,config:{tableFormat:'grouped'}},{type:'heatmap'}), /not compatible/);
});

test('unimplemented typed inputs cannot enter the raw linked store', () => {
  const source = {id:'a',type:'box',payload:{type:'box',data:[['A'],[1]],config:{inputData:{kind:'summary'}}}};
  const target = {id:'b',type:'box',payload:{type:'box',data:[['B'],[2]],config:{}}};
  const store = api.createStore({tabs:[source,target]});
  assert.equal(api.canLinkPayload(source.payload,'box'),false);
  assert.throws(() => store.makeLink(source,target), /certified linked projection/);
  assert.throws(() => store.makeLink(target,source), /certified linked projection/);
  assert.throws(() => store.importView(source,{sourceKey:'a',data:source.payload.data}), /certified linked projection/);
  assert.equal(store.datasetCount(),0);
  assert.equal(source.datasetId,undefined);
  assert.equal(target.datasetId,undefined);
});

test('shared raw owner catalog admits Histogram and Surface without inventing cross-type mappings', () => {
  assert.deepEqual(api.rawOwnerTypes, ['box','heatmap','pca','scatter','line','hist','surface']);
  assert.ok(Object.isFrozen(api.rawOwnerTypes));
  for (const type of ['hist','surface']) {
    const source = {type, data:[['X','Y','Z'],[1,2,3]], config:{}};
    for (const target of api.rawOwnerTypes) assert.equal(api.canLinkPayload(source,target),target===type);
    assert.equal(api.canLinkPayload({...source,config:{inputData:{kind:'summary'}}},type),false);
  }
  const source = {type:'surface',data:[['X','Y','Z'],[1,2,3]],config:{
    axisMap:{x:1,y:2,z:0},labels:{x:'Owner title'},rotation:{x:4},settings:{showGrid:true}
  }};
  const target = api.prepareLinkedTargetPayload(source,{type:'surface',config:{}});
  assert.deepEqual(target.config,{axisMap:{x:1,y:2,z:0}});
  target.config.axisMap.x=0;
  assert.equal(source.config.axisMap.x,1);
});
