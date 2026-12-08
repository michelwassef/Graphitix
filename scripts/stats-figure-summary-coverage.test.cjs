'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// The figure summary is a pure projection of the supplied report model.
// No browser, simulated statistics or tab singleton is needed to test coverage.
global.Shared = {};
require('../js/shared/pValueFormatter.js');
require('../js/shared/statsFigureSummary.js');
const { normalizeModel } = global.Shared.statsFigureSummary;

function compact(type, sections, tabId = 'figure-owner-a') {
  return normalizeModel({
    figureSummary: { kind: 'inferential', sections }
  }, tabId, type).sections[0].rows;
}

function groupedComparisonReport(count = 10) {
  return [
    { key: 'analysis', rows: [{ label: 'Analysis', value: 'Grouped linear comparison' }] },
    { key: 'results', rows: [
      { label: 'A · association', value: 'r = 0.9', figureRole: 'association' },
      { label: 'B · association', value: 'r = 0.4', figureRole: 'association' }
    ] },
    { key: 'comparisons', rows: Array.from({ length: count }, (_, index) => ({
      label: index === 0 ? 'Equal slopes' : `Pair ${index + 1}`,
      value: `p = ${((index + 1) / 100).toFixed(2)}`,
      figureRole: 'comparison'
    })) }
  ];
}

test('Scatter presents the whole tested family instead of cherry-picking a comparison', () => {
  const rows = compact('scatter', groupedComparisonReport());
  assert.equal(rows.some(row => /Equal slopes|Pair 2/.test(row.value)), false);
  const family = rows.filter(row => row.label === 'Comparisons');
  assert.equal(family.length, 1);
  assert.match(family[0].value, /10 comparisons evaluated/);
  assert.match(family[0].value, /complete statistical report/);
});

test('Box lists all comparison results without a misleading omission notice', () => {
  const rows = compact('box', [
    { key: 'analysis', rows: [{ label: 'Analysis', value: 'One-way comparison' }] },
    { key: 'comparisons', rows: [
      { label: 'A vs B', value: 'p = 0.02', figureRole: 'comparison' },
      { label: 'A vs C', value: 'p = 0.03', figureRole: 'comparison' }
    ] }
  ]);
  assert.ok(rows.some(row => /0\.02/.test(row.value)));
  assert.ok(rows.some(row => /0\.03/.test(row.value)));
  assert.equal(rows.some(row => row.label === 'Comparisons'), false);
});

test('Pie combined comparison row counts every represented comparison', () => {
  const rows = compact('pie', [
    { key: 'results', rows: [
      { label: 'Overall', value: 'p = 0.01', figureRole: 'test' },
      { label: 'A vs B', value: 'p = 0.02', figureRole: 'comparison' },
      { label: 'A vs C', value: 'p = 0.03', figureRole: 'comparison' }
    ] }
  ]);
  assert.ok(rows.some(row => row.label === 'Comparisons' && row.value.includes('A vs C')));
  assert.equal(rows.some(row => row.label === 'Comparison coverage'), false);
});

test('Coverage is computed anew for each owner and does not mutate the original report', () => {
  const source = groupedComparisonReport(6);
  const before = JSON.stringify(source);
  const a = compact('scatter', source, 'figure-owner-a');
  const b = compact('box', source, 'figure-owner-b');
  assert.match(a.find(row => row.label === 'Comparisons').value, /6 comparisons evaluated/);
  assert.match(b.find(row => row.label === 'Comparisons').value, /6 comparisons evaluated/);
  assert.equal(JSON.stringify(source), before);
});

test('An explicit non-inferential/explanatory entry is not counted as an omitted comparison', () => {
  const sections = groupedComparisonReport(2);
  sections[2].rows.push({ label: 'Pairwise family', value: 'Full family available', figureRole: 'explanatory' });
  const rows = compact('scatter', sections);
  // Both computable contrasts fit, so the better compact summary shows
  // both. The explicitly explanatory row is neither an extra comparison nor
  // a reason to replace complete results with an unnecessary family count.
  assert.ok(rows.some(row => row.label === 'Equal slopes'));
  assert.ok(rows.some(row => row.label === 'Pair 2'));
  assert.equal(rows.some(row => row.label === 'Pairwise family'), false);
});

test('ROC individual comparison is counted when it originates in Results', () => {
  const rows = compact('roc', [
    { key: 'results', rows: [
      { label: 'ROC 1', value: 'AUC = 0.81', figureRole: 'effect' },
      { label: 'ROC 2', value: 'AUC = 0.74', figureRole: 'effect' },
      { label: 'Curve comparison', value: 'p = 0.04', figureRole: 'comparison' }
    ] }
  ]);
  assert.ok(rows.some(row => row.label === 'Comparison'));
  assert.equal(rows.some(row => row.label === 'Comparison coverage'), false);
});

test('Duplicate numerical values do not collapse distinct omitted comparison identities', () => {
  const sections = groupedComparisonReport(4);
  sections[2].rows.forEach(row => { row.value = 'p = 0.05'; });
  const rows = compact('scatter', sections);
  assert.match(rows.find(row => row.label === 'Comparisons').value, /4 comparisons evaluated/);
});

test('Results explicitly excluded from the figure are not counted as omitted', () => {
  const sections = groupedComparisonReport(2);
  sections[2].rows[1].figureInclude = false;
  const rows = compact('scatter', sections);
  assert.equal(rows.some(row => row.label === 'Comparison coverage'), false);
});

test('Large Box families remain compact and keep the omnibus result', () => {
  const rows = compact('box', [
    { key:'analysis', rows:[{ label:'Analysis', value:'One-way ANOVA + Holm' }] },
    { key:'tests', rows:[{ label:'Omnibus', value:'F(3, 36) = 6.4; p = 0.003', figureRole:'test' }] },
    { key:'comparisons', rows:Array.from({length:8}, (_, i) => ({
      label:`Treatment ${i+1} vs Control`, value:`adjusted p = ${0.01*(i+1)}`, figureRole:'comparison'
    })) }
  ]);
  assert.equal(rows.length, 3);
  assert.match(rows[1].value, /F\(3, 36\)/);
  assert.match(rows[2].value, /8 comparisons evaluated/);
  assert.equal(rows.some(row => /Treatment 1/.test(row.value)), false);
});

test('All three comparisons are retained when they fit and no fourth is silently selected', () => {
  const source = groupedComparisonReport(3);
  const box = compact('box', [source[0], source[2]]);
  for(let i = 1; i <= 3; i++) assert.ok(box.some(row => row.label === (i === 1 ? 'Equal slopes' : `Pair ${i}`)));
  assert.equal(box.some(row => row.label === 'Comparisons'), false);
  const scatter = compact('scatter', source);
  assert.equal(scatter.filter(row => row.label === 'Comparisons').length, 1);
  assert.equal(scatter.some(row => /Equal slopes/.test(row.value)), false);
});
