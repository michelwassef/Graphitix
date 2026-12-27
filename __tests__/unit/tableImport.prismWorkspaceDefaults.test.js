'use strict';
const assert = require('node:assert/strict');
const { planPrismWorkspaceImport } = require('../../js/shared/tableImport.js');

function plan(views){
  return planPrismWorkspaceImport({
    prismTables: [], prismNativeTableViews: [], prismImportViews: views
  });
}

test('admitted table-only raw and summary views initialize both panels off', () => {
  const raw = { id: 't1:raw-data-only', tableId: 't1', graphId: '', title: 'Raw (data only)',
    prismMeta: { supported: true, sourceFormat: 'prism', component: 'box', adapter: 'box-single',
      nativeGraphImported: false, graphTypeSource: 'source-table-only' } };
  const summary = { id: 't2:summary-data-only', tableId: 't2', graphId: '', title: 'Summary (data only)',
    summaryPlan: { schema: {}, matrix: [], components: ['box'], graph: null, prismAnalyses: [] },
    prismMeta: { supported: true, component: 'box', adapter: 'prism-independent-summary' } };
  const tableOnly = { id: 't3:table-only', tableId: 't3', graphId: '', title: 'Table',
    prismMeta: { supported: true, sourceFormat: 'pzfx', component: 'box' } };
  const before = JSON.stringify([raw, summary, tableOnly]);
  const result = plan([raw, summary, tableOnly]);
  assert.equal(JSON.stringify([raw, summary, tableOnly]), before);
  for(const view of result.views){
    assert.deepEqual(view.initialPanelVisibility, { graph: false, statistics: false });
  }
  assert.deepEqual(result.tables, []);
  assert.deepEqual(result.nativeTableViews, []);
});

test('graph-backed, grouped reduction and admitted analysis views keep ordinary presentation', () => {
  const graph = { id: 't4:g1', tableId: 't4', graphId: 'g1', title: 'Box graph',
    prismMeta: { supported: true, component: 'box' } };
  const unsupported = { id: 't5:g2', tableId: 't5', graphId: 'g2', title: 'Unsupported',
    prismMeta: { supported: false, component: '' } };
  const summaryAnalysis = { id: 't6:summary-data-only', tableId: 't6', graphId: '',
    summaryPlan: { schema: {}, matrix: [], components: ['box'], graph: null,
      prismAnalyses: [{ id: 'analysis-1' }] },
    prismMeta: { supported: true, component: 'box', adapter: 'prism-independent-summary' } };
  const nativeAnalysis = { id: 't7:table-only', tableId: 't7', graphId: '', title: 'Source',
    prismMeta: { supported: true, component: 'box', nativeAnalysisUids: ['analysis-2'] } };
  const analysisDerived = { id: 't8:raw-data-only', tableId: 't8', graphId: '', title: 'Derived source',
    prismMeta: { supported: true, component: 'box', nativeLineageStatus: 'analysis-derived' } };
  const grouped = { id: 't9:g3', tableId: 't9', graphId: 'g3', title: 'Heatmap',
    groupedReductionPlan: { sourceViewId: 't9:grouped-source' },
    prismMeta: { supported: true, component: 'heatmap' } };
  const groupedSource = { id: 't9:grouped-source', tableId: 't9', graphId: '', title: 'Grouped source',
    prismMeta: { supported: true, component: 'box' } };
  const result = plan([graph, unsupported, summaryAnalysis, nativeAnalysis, analysisDerived,
    grouped, groupedSource]);
  for(const view of result.views){
    assert.equal(Object.hasOwn(view, 'initialPanelVisibility'), false, view.id);
  }
});
