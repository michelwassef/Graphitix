'use strict';
const assert = require('node:assert/strict');
require('../../js/shared/chartStyle.js');
require('../../js/shared/componentLifecycle.js');
const summary = require('../../js/shared/summaryData.js');
const api = require('../../js/shared/linkedDatasets.js');
require('../../js/shared/datasetPresentation.js');
require('../../js/shared/workspaceToolbar.js');
require('../../js/components/line.js');
require('../../js/components/scatter.js');
const { line, scatter } = global.Components;

const before = [0, 1, 2, 3, 4, 5, 6];
const after = [0, 4, 5, 6];
const schema = { layout: 'xy', datasets: 2, format: { version: 1, kind: 'summary', center: 'mean', uncertainty: 'sd', sampleSize: true } };
const data = [['X','Same','','','Same','',''],[1,10,2,5,20,3,6]];
const record = (id, index) => ({ sourceId: id, order: index, role: 'dataset-series', plotObjectId: `plot-${id}`,
  xyPresentation: 'mean-sd', uncertaintyVisible: true });
function fixture(type) {
  return summary.createIndependentPayload({ type, config: {
    prismDatasetPresentation: [record('A', 0), record('B', 1)],
    prismDatasetIds: ['A', 'B'], prismXYPresentation: ['mean-sd','mean-sd'], prismXYUncertaintyVisible: [true,true]
  } }, schema, { matrix: data });
}
function plan(component, payload, oldIds, newIds, matrix, history) {
  const transform = api.columnIdentityTransform(oldIds, newIds, history);
  const groups = transform.blocks(3, 1);
  const projected = { groups, payload: { ...payload, data: matrix, config: { ...payload.config,
    inputData: { ...schema, datasets: groups.oldByNew.length } } } };
  return { payload: component.planLinkedColumnTransform(payload, transform, matrix, null, projected), history: transform.detached };
}
const reduced = data.map(row => [row[0],...row.slice(4)]);

test('raw Line regression overlay metadata follows deleted series and restores only removed styles', () => {
  const original = { type: 'line', data: [['X','A','B','C'],[1,2,3,4]], config: { viewMode:'2d', tableFormat:'single',
    labelColors: { A:'red',B:'blue',C:'green' }, overlayStyles: { trend: { color:'black' },
      bySeries: { A:{trend:{color:'red'}}, B:{trend:{color:'blue'}}, C:{trend:{color:'green'}} } } } };
  const transform = api.columnIdentityTransform([0,1,2,3],[0,1,3]);
  const nextData = [['X','A','C'],[1,2,4]];
  const next = line.planLinkedColumnTransform(original, transform, nextData);
  assert.ok(next);
  assert.deepEqual(next.config.overlayStyles.bySeries, { 'group:0':{trend:{color:'red'}}, 'group:1':{trend:{color:'green'}} });
  next.data = nextData;
  next.config.overlayStyles.bySeries['group:0'] = {trend:{color:'cyan'}};
  const undo = api.columnIdentityTransform([0,1,3],[0,1,2,3],transform.detached);
  const restored = line.planLinkedColumnTransform(next, undo, original.data);
  assert.deepEqual(restored.config.overlayStyles.bySeries, { 'group:0':{trend:{color:'cyan'}}, 'group:1':{trend:{color:'blue'}}, 'group:2':{trend:{color:'green'}} });
  assert.equal(restored.config.overlayStyles.trend.color, 'black');
});

for (const type of ['line','scatter']) {
  test(`raw ${type} native series settings follow physical response blocks through delete, reorder and undo`, () => {
    const component = type === 'line' ? line : scatter;
    const prefix = type === 'line' ? 1 : 2;
    const data = type === 'line'
      ? [['X','A','A','B','B','C','C'],[1,10,11,20,21,30,31]]
      : [['Labels','X','A','A','B','B','C','C'],['p',1,10,11,20,21,30,31]];
    const ids = data[0].map((_value,index)=>index);
    const presentation = ['mean-ci','mean-sd','mean-sem'].map((mode,index)=>({
      sourceId:`dataset-${index}`,plotObjectId:`plot-${index}`,order:index,
      role:'dataset-series',xyPresentation:mode,uncertaintyVisible:index!==1
    }));
    const payload = {type,data,config:{viewMode:'2d',tableFormat:'grouped',replicates:2,
      graphType:'scatter',xReplicates:false,groupLabels:['A','B','C'],
      prismDatasetIds:['dataset-0','dataset-1','dataset-2'],prismDatasetPresentation:presentation,
      prismXYPresentation:['mean-ci','mean-sd','mean-sem'],prismXYUncertaintyVisible:[true,false,true],
      uncertaintyDisplay:'mixed',uncertaintyMetric:'mixed',
      labelColors:{'plot:plot-0':'red','plot:plot-1':'blue','plot:plot-2':'green'},
      ...(type==='line' ? {seriesStyles:{'plot:plot-0':{fill:'red'},'plot:plot-1':{fill:'blue'},'plot:plot-2':{fill:'green'}}}
        : {labelStyles:{'plot:plot-0':{fill:'red'},'plot:plot-1':{fill:'blue'},'plot:plot-2':{fill:'green'}}})
    }};
    const removeCount = type === 'line' ? 2 : 2;
    const removed = Array.from({length:removeCount},(_value,index)=>prefix+index);
    const nextIds = ids.filter(id=>!removed.includes(id));
    const nextData = data.map(row=>nextIds.map(id=>row[id]));
    const transform = api.columnIdentityTransform(ids,nextIds);
    const deleted = component.planLinkedColumnTransform(payload,transform,nextData);
    assert.ok(deleted);
    assert.deepEqual(deleted.config.prismDatasetIds,['dataset-1','dataset-2']);
    assert.deepEqual(deleted.config.prismXYPresentation,['mean-sd','mean-sem']);
    assert.deepEqual(deleted.config.prismXYUncertaintyVisible,[false,true]);
    assert.deepEqual(deleted.config.prismDatasetPresentation.map(record=>[
      record.sourceId,record.plotObjectId,record.order,record.xyPresentation,record.uncertaintyVisible
    ]),[['dataset-1','plot-1',0,'mean-sd',false],['dataset-2','plot-2',1,'mean-sem',true]]);
    const styleMap = type==='line' ? deleted.config.seriesStyles : deleted.config.labelStyles;
    assert.deepEqual(styleMap,{'group:0':{fill:'blue'},'group:1':{fill:'green'}});
    deleted.data=nextData;
    const changed = type==='line' ? deleted.config.seriesStyles : deleted.config.labelStyles;
    changed['group:0']={fill:'cyan'};
    const restoredIds = ids;
    const undo = api.columnIdentityTransform(nextIds,restoredIds,transform.detached);
    const restored = component.planLinkedColumnTransform(deleted,undo,data);
    assert.ok(restored);
    assert.deepEqual(restored.config.prismDatasetIds,['dataset-0','dataset-1','dataset-2']);
    assert.deepEqual(restored.config.prismDatasetPresentation.map(record=>[
      record.sourceId,record.plotObjectId,record.order
    ]),[['dataset-0','plot-0',0],['dataset-1','plot-1',1],['dataset-2','plot-2',2]]);
    assert.deepEqual(type==='line' ? restored.config.seriesStyles : restored.config.labelStyles,
      {'group:0':{fill:'red'},'group:1':{fill:'cyan'},'group:2':{fill:'green'}});
    assert.deepEqual(payload.config.prismDatasetPresentation,presentation);
  });
}

for (const type of ['line','scatter']) {
  test(`raw ${type} mixed Prism uncertainty records and plot styles follow a proven [1,2,0] reorder`, () => {
    const component = type === 'line' ? line : scatter;
    const prefix = type === 'line' ? 1 : 2;
    const data = type === 'line'
      ? [['X','A','','B','','C',''],[1,10,11,20,21,30,31],[2,12,13,22,23,32,33]]
      : [['Label','X','A','','B','','C',''],['p',1,10,11,20,21,30,31],['q',2,12,13,22,23,32,33]];
    const oldIds = data[0].map((_value,index)=>index);
    const span = 2;
    const newIds = oldIds.slice(0,prefix).concat(oldIds.slice(prefix+span,prefix+3*span),oldIds.slice(prefix,prefix+span));
    const nextData = data.map(row=>newIds.map(index=>row[index]));
    const modes = [
      { sourceId:'dataset-A', plotObjectId:'plot-A', order:0, role:'dataset-series', xyPresentation:'mean-ci', uncertaintyVisible:true,
        observations:[{sourceRowId:101,label:{visible:true,textSource:'row-title',sourceColumn:0}}] },
      { sourceId:'dataset-B', plotObjectId:'plot-B', order:1, role:'dataset-series', xyPresentation:'mean-ci', uncertaintyVisible:true,
        observations:[{sourceRowId:202,label:{visible:true,textSource:'row-title',sourceColumn:0}}] },
      { sourceId:'dataset-C', plotObjectId:'plot-C', order:2, role:'dataset-series', xyPresentation:'mean-sd', uncertaintyVisible:false,
        observations:[{sourceRowId:303,label:{visible:true,textSource:'row-title',sourceColumn:0}}] }
    ];
    const styleMap = {
      'plot:plot-A':{fill:'red'},
      'plot:plot-B':{fill:'blue'},
      'plot:plot-C':{fill:'green'}
    };
    const payload = { type, data, config:{ viewMode:'2d', tableFormat:'grouped', replicates:span,
      graphType:'scatter', groupLabels:['A','B','C'], uncertaintyDisplay:'mixed', uncertaintyMetric:'mixed',
      xReplicates:false,
      prismDatasetIds:['dataset-A','dataset-B','dataset-C'], prismDatasetPresentation:modes,
      prismXYPresentation:modes.map(record=>record.xyPresentation),
      prismXYSourcePresentation:modes.map(record=>record.xyPresentation),
      prismXYUncertaintyVisible:modes.map(record=>record.uncertaintyVisible),
      labelColors:{'plot:plot-A':'red','plot:plot-B':'blue','plot:plot-C':'green'},
      ...(type==='line' ? {seriesStyles:styleMap} : {labelStyles:styleMap})
    }};
    const before = JSON.stringify(payload);
    const transform = api.columnIdentityTransform(oldIds,newIds);
    expect(transform.blocks(span,prefix).oldByNew).toEqual([1,2,0]);
    const result = component.planLinkedColumnTransform(payload,transform,nextData);
    expect(result).not.toBeNull();
    expect(result.config.prismDatasetIds).toEqual(['dataset-B','dataset-C','dataset-A']);
    expect(result.config.prismDatasetPresentation.map(record=>[
      record.sourceId,record.plotObjectId,record.order,record.xyPresentation,record.uncertaintyVisible
    ])).toEqual([
      ['dataset-B','plot-B',0,'mean-ci',true],
      ['dataset-C','plot-C',1,'mean-sd',false],
      ['dataset-A','plot-A',2,'mean-ci',true]
    ]);
    expect(result.config.prismXYPresentation).toEqual(['mean-ci','mean-sd','mean-ci']);
    expect(result.config.prismXYSourcePresentation).toEqual(['mean-ci','mean-sd','mean-ci']);
    expect(result.config.prismXYUncertaintyVisible).toEqual([true,false,true]);
    expect(result.config.prismDatasetPresentation.map(record=>record.observations.map(item=>item.sourceRowId)))
      .toEqual([[202],[303],[101]]);
    expect(type==='line' ? result.config.seriesStyles : result.config.labelStyles).toEqual({
      'group:0':{fill:'blue'},'group:1':{fill:'green'},'group:2':{fill:'red'}
    });
    expect(result.config.labelColors).toEqual({
      'group:0':'blue','group:1':'green','group:2':'red'
    });
    const rowMoved = nextData.slice();
    [rowMoved[1],rowMoved[2]] = [rowMoved[2],rowMoved[1]];
    expect(component.planLinkedColumnTransform(payload,transform,rowMoved)).toBeNull();
    expect(JSON.stringify(payload)).toBe(before);
  });
}

for (const xReplicates of [false,true]) {
  test(`raw Scatter physical blocks preserve typography and paint through deletion, reorder and history (replicated X: ${xReplicates})`, () => {
    const prefix = xReplicates ? 3 : 2;
    const header = ['Labels','X title',...(xReplicates ? [''] : []),'A','','B','','C',''];
    const data = [header, ['p',1,...(xReplicates ? [2] : []),10,11,20,21,30,31]];
    const ids = header.map((_,i)=>i);
    const reducedIds = ids.filter(i=>i !== prefix && i !== prefix+1);
    const select = columns => data.map(row=>columns.map(col=>row[col]));
    const original = { type:'scatter', data, config:{ viewMode:'2d', graphType:'scatter',
      tableFormat:'grouped', replicates:2, xReplicates, groupLabels:['A','B','C'],
      labelColors:{ A:'red', B:'blue', C:'green' }, labelShapes:{ 'group:0':'circle','group:1':'square' },
      labelStyles:{ 'group:0':{size:12}, 'group:1':{size:24}, C:{size:36} } } };
    const snapshot = JSON.stringify(original);
    const transform = api.columnIdentityTransform(ids,reducedIds);
    const next = scatter.planLinkedColumnTransform(original,transform,select(reducedIds));
    assert.ok(next);
    assert.deepEqual(next.config.groupLabels,['B','C']);
    assert.deepEqual(next.config.labelColors,{B:'blue',C:'green'});
    assert.deepEqual(next.config.labelShapes,{'group:0':'square'});
    assert.deepEqual(next.config.labelStyles,{'group:0':{size:24},C:{size:36}});
    next.data = select(reducedIds);
    next.config.labelColors.B = 'cyan';
    const undo = api.columnIdentityTransform(reducedIds,ids,transform.detached);
    const restored = scatter.planLinkedColumnTransform(next,undo,data);
    assert.ok(restored);
    assert.deepEqual(restored.config.groupLabels,['A','B','C']);
    assert.deepEqual(restored.config.labelColors,{A:'red',B:'cyan',C:'green'});
    assert.deepEqual(restored.config.labelStyles,original.config.labelStyles);
    const reorderedIds = ids.slice(0,prefix).concat(ids.slice(prefix+2,prefix+4),ids.slice(prefix,prefix+2),ids.slice(prefix+4));
    const moved = scatter.planLinkedColumnTransform(original,api.columnIdentityTransform(ids,reorderedIds),select(reorderedIds));
    assert.ok(moved);
    assert.deepEqual(moved.config.groupLabels,['B','A','C']);
    assert.deepEqual(moved.config.labelStyles,{'group:0':{size:24},'group:1':{size:12},C:{size:36}});
    assert.equal(JSON.stringify(original),snapshot);
    const split = ids.filter(i=>i!==prefix);
    assert.equal(scatter.planLinkedColumnTransform(original,api.columnIdentityTransform(ids,split),select(split)),null);
    const legacy = {...original,config:{...original.config,fontStyles:{'legend-0':{size:24}}}};
    assert.equal(scatter.planLinkedColumnTransform(legacy,api.columnIdentityTransform(ids,reducedIds),select(reducedIds)),null);
    const duplicate = {...original,data:data.map(row=>row.slice())};
    duplicate.data[0][prefix+2] = 'A';
    assert.equal(scatter.planLinkedColumnTransform(duplicate,api.columnIdentityTransform(ids,reducedIds),select(reducedIds)),null);
    const source = {cells:data,columnIds:ids,nextColumnId:ids.length};
    const insertion = scatter.prepareLinkedColumnSplice(original,source,api.planDirectColumnSplice(source,{index:prefix,remove:0,insert:2}));
    assert.ok(insertion);
    assert.equal(insertion.data[0][prefix],'Group 1 title');
    assert.equal(insertion.data[0][prefix+1],'');
    const inserted = scatter.planLinkedColumnTransform(original,api.columnIdentityTransform(ids,insertion.columnIds),insertion.data);
    assert.deepEqual(inserted.config.groupLabels,['Group 1','A','B','C']);
    assert.deepEqual(inserted.config.labelStyles,{'group:1':{size:12},'group:2':{size:24},C:{size:36}});
  });
}

for (const [type,component,field] of [['line',line,'seriesStyles'], ['scatter',scatter,'labelStyles']]) {
  test(`${type} remaps duplicate-name summary series by group and plot identity and preserves detached presentation`, () => {
    const original = fixture(type);
    original.config[field] = { 'group:0':{fill:'red',fitCurveVisible:false}, 'group:1':{fill:'blue'}, 'plot:plot-A':{shape:'circle'}, 'plot:plot-B':{shape:'square'} };
    const snapshot = JSON.stringify(original);
    const deleted = plan(component, original, before, after, reduced);
    assert.ok(deleted.payload);
    const c = deleted.payload.config;
    assert.deepEqual(c[field], {'group:0':{fill:'blue',shape:'square'}});
    assert.deepEqual(c.prismDatasetIds, ['B']);
    assert.equal(c.prismDatasetPresentation[0].plotObjectId, 'plot-B');
    assert.equal(c.prismDatasetPresentation[0].order, 0);
    assert.equal(c.prismDatasetPresentation[0].index, 0);
    deleted.payload.data = reduced;
    c[field]['group:0'] = {fill:'cyan',fitCurveVisible:false};
    const restored = plan(component, deleted.payload, after, before, data, deleted.history).payload;
    assert.ok(restored);
    assert.deepEqual(restored.config[field], {
      'group:0':{fill:'red',fitCurveVisible:false,shape:'circle'},
      'group:1':{fill:'cyan',fitCurveVisible:false}
    });
    const reorderedIds=[0,4,5,6,1,2,3];
    const reorderedData=data.map(row=>[row[0],...row.slice(4),...row.slice(1,4)]);
    const reordered=plan(component,original,before,reorderedIds,reorderedData).payload;
    assert.ok(reordered);
    assert.deepEqual(reordered.config[field]['group:0'],{fill:'blue',shape:'square'});
    assert.deepEqual(reordered.config[field]['group:1'],{fill:'red',fitCurveVisible:false,shape:'circle'});
    assert.deepEqual(restored.config.prismDatasetIds, ['A','B']);
    assert.deepEqual(restored.config.prismDatasetPresentation.map(r => [r.sourceId,r.order]), [['A',0],['B',1]]);
    assert.equal(JSON.stringify(original), snapshot);
  });
  test(`${type} rejects ambiguous legacy label maps, inconsistent native identities and unremapped native analyses`, () => {
    const original = fixture(type);
    original.config[field] = { Same: {fill:'red'} };
    assert.equal(plan(component,original,before,after,reduced).payload,null);
    delete original.config[field];
    original.config.prismDatasetIds = ['B','A'];
    assert.equal(plan(component,original,before,after,reduced).payload,null);
    original.config.prismDatasetIds = ['A','B'];
    original.config.prismAnalysisSource = { sourceTableId:'table' };
    assert.equal(component.supportsLinkedSummaryAxisTransform(original),false);
    delete original.config.prismAnalysisSource;
    original.config.prismDatasetPresentation[0].observations = [{sourceRowId:1}];
    assert.equal(component.supportsLinkedSummaryAxisTransform(original),false);
  });
}
