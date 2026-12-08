'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// Production component builders can be exercised without a browser mount:
// these tests verify the source-side semantic contract before SVG compaction.
global.window = global;
global.Shared = {};
global.Components = {};
global.jStat = require('../libs/jstat.min.js');
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
global.document = {
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {}
};
require('../js/components/box.js');
require('../js/components/scatter.js');
require('../js/components/heatmap.js');

const summaryRows = model => (model?.sections || []).flatMap(section => section.rows || []);
const project = (model, type, owner = 'test-owner-a') =>
  Shared.statsFigureSummary.normalizeModel({ figureSummary:model }, owner, type).sections[0].rows;
const displayed = rows => rows.map(row => `${row.label}: ${row.value}`).join('\n');

function boxFamily(count) {
  const rows = Array.from({ length:count }, (_, index) => ({
    comparison:`Group ${index + 1} vs Control`,
    t:1.2 + index,
    df:30,
    p:(index + 1) / 1000,
    padjust:(index + 1) / 500
  }));
  const model = { ok:true, correctionCount:count, tables:[
    { caption:'Overall test summary', section:'summary', columns:[{ key:'metric' }, { key:'value' }], rows:[
      {metric:'Test', value:'ANOVA'}, {metric:'F',value:'5.42567'}, {metric:'df',value:'3, 45'}, {metric:'p-value',value:0.00210000123}
    ] },
    { caption:'Pairwise comparisons', section:'comparisons', columns:[{key:'comparison'}, {key:'p'}, {key:'padjust'}], rows }
  ] };
  const report = { analysisSpec:{mode:'single',analysisLabel:'ANOVA + Holm post hoc',ciLevel:0.95,correction:'holm'} };
  return { rows, model, report, summary:Components.box.__testHooks.buildFigureSummary(model,report) };
}

function scatterFamily(count) {
  const pairwiseRows = Array.from({ length:count }, (_, index) => ({
    pair:`Dataset ${index + 1} vs Reference`,
    slopesP:(index + 1)/1000,
    slopesAdjP:(index + 1)/500,
    decisionCode:'different-slopes',
    conclusion:'different slopes'
  }));
  const summary = Components.scatter.__testHooks.buildScatterFigureSummary({}, {
    associationMethod:'pearson', grouped:true,
    groupedLinearComparison:{
      overall:{slopesTest:{fStatistic:6.22451,df1:2,df2:40,pValue:0.00210000123}},
      pairwiseRows
    }
  }, { regressionModeValue:'linear', fitMethodValue:'ols', fitSpec:{confidenceLevel:95} }, { groupedReports:[] });
  return {pairwiseRows, summary};
}

function heatmapFamily(count, numberMeetingCriterion) {
  const pairResults = Array.from({length:count}, (_,index) => ({
    left:`Column ${index + 1}`, right:'Reference', raw:0.2 + index/100,
    n:30, rawPValue:(index + 1)/1000,
    adjustedPValue:index < numberMeetingCriterion ? 0.01 : 0.20,
    pMethod:'two-sided Student t approximation'
  }));
  const summary = Components.heatmap.__testHooks.buildFigureSummary({
    type:'correlation',method:'pearson',itemCount:count+1,pairCount:count,
    showSignificance:true,significanceCorrection:'bh',inferenceLevel:0.05,
    pairResults,decimals:3
  });
  return { pairResults, summary };
}

test('Box: never sorts/truncates post-hoc comparisons by p-value and preserves the omnibus', () => {
  const {model,report,rows,summary} = boxFamily(12);
  const snapshot=JSON.stringify(model);
  const created=summaryRows(summary);
  const family=created.find(row => row.figureRole==='comparison-family');
  assert.ok(family);
  assert.equal(family.figureFamilyCount,12);
  assert.equal(created.filter(row => /^Group \d/.test(row.label)).length,0);
  assert.match(displayed(project(summary,'box')),/12 comparisons evaluated/);
  assert.match(displayed(project(summary,'box')),/ANOVA/);
  assert.equal(rows.length,12);
  assert.equal(JSON.stringify(model),snapshot);
  const backwards={...model,tables:[model.tables[0], {...model.tables[1],rows:rows.slice().reverse()}]};
  assert.equal(displayed(project(Components.box.__testHooks.buildFigureSummary(backwards,report),'box')),
    displayed(project(summary,'box')));
});

test('Box: a small family retains every contrast with original identities and p-values', () => {
  const {summary}=boxFamily(2);
  assert.equal(summaryRows(summary).filter(row=>row.figureRole==='comparison').length,2);
  const text=displayed(project(summary,'box'));
  assert.match(text,/Group 1 vs Control/);
  assert.match(text,/Group 2 vs Control/);
  assert.doesNotMatch(text,/comparisons evaluated/);
});

test('Scatter: overall inference and a large pairwise family coexist without significance selection', () => {
  const {summary,pairwiseRows}=scatterFamily(10);
  const rows=summaryRows(summary);
  assert.equal(rows.filter(row => row.figureRole==='comparison').length,0);
  assert.equal(rows.filter(row => row.figureRole==='comparison-family').length,1);
  assert.equal(rows.find(row => row.figureRole==='comparison-family').figureFamilyCount,10);
  assert.ok(rows.find(row => row.label==='Equal slopes across datasets' && row.figureRole==='test'));
  const figure=displayed(project(summary,'scatter'));
  assert.match(figure,/10 dataset pairs evaluated/);
  assert.match(figure,/Equal slopes across datasets/);
  assert.match(figure,/p = 0.002/);
  assert.doesNotMatch(figure,/Dataset 1 vs Reference/);
  assert.equal(pairwiseRows.length,10);
});

test('Heatmap: a full pairwise family is summarized by a count, not selected significant rows', () => {
  const {summary,pairResults}=heatmapFamily(10,4);
  const rows=summaryRows(summary);
  const family=rows.find(row => row.figureRole==='comparison-family');
  assert.equal(family.figureFamilyCount,10);
  assert.match(family.value,/4 of 10 computable pairs/);
  assert.equal(rows.filter(row => row.figureRole==='comparison').length,0);
  const figure=displayed(project(summary,'heatmap'));
  assert.match(figure,/Benjamini–Hochberg adjustment across 10/);
  assert.match(figure,/4 of 10 computable pairs/);
  assert.doesNotMatch(figure,/Column 1 vs Reference/);
  assert.equal(pairResults.length,10);
});

test('Heatmap: no significant pairs is a family-level result without cherry-picking the strongest', () => {
  const {summary}=heatmapFamily(8,0);
  const text=displayed(project(summary,'heatmap'));
  assert.match(text,/0 of 8 computable pairs/);
  assert.doesNotMatch(text,/Strongest:/);
  assert.doesNotMatch(text,/Column 1 vs Reference/);
});

test('Heatmap: every member of a small family is included when space permits', () => {
  const {summary}=heatmapFamily(2,1);
  const text=displayed(project(summary,'heatmap'));
  assert.match(text,/Column 1 vs Reference/);
  assert.match(text,/Column 2 vs Reference/);
  assert.doesNotMatch(text,/Pairwise inference: 1 of 2/);
});

test('Each normalization uses its own tab owner without mutating canonical reports', () => {
  const a=boxFamily(7).summary;
  const b=heatmapFamily(9,3).summary;
  const beforeA=JSON.stringify(a); const beforeB=JSON.stringify(b);
  const first=displayed(project(a,'box','tab-A'));
  const other=displayed(project(b,'heatmap','tab-B'));
  assert.equal(displayed(project(a,'box','tab-A')),first);
  assert.notEqual(first,other);
  assert.equal(JSON.stringify(a),beforeA);
  assert.equal(JSON.stringify(b),beforeB);
});


test('Computed Box post-hoc statistics are retained in the full model; figures stay within five rows', () => {
  const samples=[[1,3,4,7,6],[4,5,8,9,10],[9,11,12,14,15]];
  for(const [postHoc,testKind,paired,variant] of [
    ['tukey','parametric',false,'classic'],
    ['gamesHowell','parametric',false,'welch'],
    ['nemenyi','nonparametric',true,'friedman']
  ]){
    const model=Shared.boxStatsModel.computeBoxStatsModel({
      mode:'single', statsMode:'all', statsPostHoc:postHoc, statsTest:testKind,
      statsPaired:paired,
      statsParametricVariant:testKind==='parametric' ? variant : 'classic',
      statsNonParametricVariant:testKind==='nonparametric' ? variant : 'kruskalWallis',
      selection:samples.map((values,index)=>({values,index,label:`Group ${index}`}))
    });
    assert.equal(model.ok,true,postHoc);
    assert.equal(model.pairs.length,3,postHoc);
    const original=JSON.stringify(model);
    const summary=Components.box.__testHooks.buildFigureSummary(model,model.report);
    for(const pair of model.pairs){
      const row=summaryRows(summary).find(item => item.label===`${pair.labelA} vs ${pair.labelB}`);
      assert.ok(row,`${postHoc}: ${pair.labelA} vs ${pair.labelB}`);
      const value=(row.valueParts || []).map(part => typeof part==='string' ? part : part?.fallback || '').join('');
      const computed=/statistic = q = ([\d.]+)/.exec(value);
      assert.ok(computed,`${postHoc}: canonical q statistic`);
      assert.ok(Math.abs(Number(computed[1])-pair.stat)<0.01,postHoc);
    }
    const compact=project(summary,'box');
    assert.ok(compact.length<=5,`${postHoc}: ${compact.length} compact rows`);
    assert.match(displayed(compact),/3 comparisons evaluated/);
    assert.equal(JSON.stringify(model),original);
  }
});
