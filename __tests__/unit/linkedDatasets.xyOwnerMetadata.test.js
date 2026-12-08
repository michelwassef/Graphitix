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

for (const [type,component,field] of [['line',line,'seriesStyles'], ['scatter',scatter,'labelStyles']]) {
  test(`${type} remaps duplicate-name summary series by group and plot identity and preserves detached presentation`, () => {
    const original = fixture(type);
    original.config[field] = { 'group:0':{fill:'red',fitCurveVisible:false}, 'group:1':{fill:'blue'}, 'plot:plot-A':{shape:'circle'}, 'plot:plot-B':{shape:'square'} };
    const snapshot = JSON.stringify(original);
    const deleted = plan(component, original, before, after, reduced);
    assert.ok(deleted.payload);
    const c = deleted.payload.config;
    assert.deepEqual(c[field], {'group:0':{fill:'blue'},'plot:plot-B':{shape:'square'}});
    assert.deepEqual(c.prismDatasetIds, ['B']);
    assert.equal(c.prismDatasetPresentation[0].plotObjectId, 'plot-B');
    assert.equal(c.prismDatasetPresentation[0].order, 0);
    assert.equal(c.prismDatasetPresentation[0].index, 0);
    deleted.payload.data = reduced;
    c[field]['group:0'] = {fill:'cyan',fitCurveVisible:false};
    const restored = plan(component, deleted.payload, after, before, data, deleted.history).payload;
    assert.ok(restored);
    assert.deepEqual(restored.config[field], {...original.config[field], 'group:1':{fill:'cyan',fitCurveVisible:false}});
    const reorderedIds=[0,4,5,6,1,2,3];
    const reorderedData=data.map(row=>[row[0],...row.slice(4),...row.slice(1,4)]);
    const reordered=plan(component,original,before,reorderedIds,reorderedData).payload;
    assert.ok(reordered);
    assert.deepEqual(reordered.config[field]['group:0'],{fill:'blue'});
    assert.deepEqual(reordered.config[field]['group:1'],{fill:'red',fitCurveVisible:false});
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
