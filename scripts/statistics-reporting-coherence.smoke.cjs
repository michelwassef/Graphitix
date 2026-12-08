'use strict';

// Dependency-free Node smoke tests for the statistical reporting patch.
// Run from the repository root: node --test scripts/statistics-reporting-coherence.smoke.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
global.window = global;
global.Shared = {};
global.jStat = require(path.join(root, 'libs/jstat.min.js'));
for (const modulePath of [
  'js/shared/pValueFormatter.js',
  'js/shared/stats.js',
  'js/shared/statsInference.js',
  'js/shared/boxStatsModel.js'
]) {
  require(path.join(root, modulePath));
}

const { stats, statsReporting, statsInference, boxStatsModel } = global.Shared;

function makeOneSample(level, alternative = 'greater') {
  return boxStatsModel.computeSingleStatsModel({
    selection: [{ label: 'A', index: 0, values: [3, 4, 5, 6, 7, 8, 9] }],
    statsTest: 'parametric',
    statsMode: 'oneSample',
    statsOneSampleValue: 2,
    statsCiLevel: level,
    statsAlternative: alternative,
    statsCorrection: 'none'
  });
}

test('p-value reporting has the same three-decimal policy for annotation and tables', () => {
  const format = statsReporting.formatPValueNumber;
  assert.equal(format(0.049), '0.049');
  assert.equal(format(0.004), '0.004');
  assert.equal(format(0.0006), '< 0.001');
  assert.equal(format(6.49e-7), '< 0.001');
  assert.equal(format(0.0123), '0.012');
  assert.equal(format(0.0001, { scientific: true }), '1 × 10⁻⁴');
});

test('decision tokens distinguish alpha-controlled tests and FDR discoveries', () => {
  const alpha = { criterion: 'alpha', level: 0.05, method: 'none' };
  const fdr = { criterion: 'fdr', level: 0.05, method: 'bh' };
  assert.equal(statsInference.classifyPValue(0.049, alpha).token, '*');
  assert.equal(statsInference.classifyPValue(0.051, alpha).token, 'NS');
  assert.equal(statsInference.classifyPValue(0.049, fdr).token, 'Discovery');
  assert.equal(statsInference.classifyPValue(0.051, fdr).token, 'No discovery');
});

test('Pearson Fisher-z interval responds to the requested confidence level', () => {
  const ci95 = stats.correlationConfidenceInterval(0.6, 25, 0.05);
  const ci90 = stats.correlationConfidenceInterval(0.6, 25, 0.10);
  assert.ok(ci95 && ci90);
  // Independent Fisher-z oracle: tanh(atanh(0.6) ± 1.959963984540054 / sqrt(22)).
  assert.ok(Math.abs(ci95.low - 0.268532361162) < 1e-8);
  assert.ok(Math.abs(ci95.high - 0.804420145678) < 1e-8);
  assert.ok(ci95.low < ci90.low);
  assert.ok(ci95.high > ci90.high);
  assert.equal(stats.correlationConfidenceInterval(1, 25, 0.05), null);
});

test('Box one-sided confidence bounds are named and do not print infinite estimates', () => {
  const model90 = makeOneSample(0.90);
  const model95 = makeOneSample(0.95);
  assert.equal(model90.ok, true);
  assert.equal(model95.ok, true);
  const table90 = model90.tables.find(table => table.columns.some(col => /one-sided CI/.test(col.label)));
  const table95 = model95.tables.find(table => table.columns.some(col => /one-sided CI/.test(col.label)));
  assert.ok(table90 && table95);
  assert.ok(table90.columns.some(col => col.label === '90% one-sided CI'));
  assert.ok(table95.columns.some(col => col.label === '95% one-sided CI'));
  const bound90 = String(table90.rows[0].ci);
  const bound95 = String(table95.rows[0].ci);
  assert.match(bound90, /^≥ [\d.]+$/);
  assert.match(bound95, /^≥ [\d.]+$/);
  assert.ok(Number(bound90.slice(2)) > Number(bound95.slice(2)));
  assert.doesNotMatch(bound90, /∞/);
});

function sampleGroups(count, size = 6) {
  return Array.from({ length: count }, (_, index) => ({
    index,
    label: `Group ${index + 1}`,
    values: Array.from({ length: size }, (_, i) => index * 10 + i / 10)
  }));
}

function boxReport(overrides = {}) {
  return boxStatsModel.computeBoxStatsModel({
    selection: sampleGroups(2),
    statsTest: 'parametric',
    statsMode: 'all',
    statsEffectParametric: 'cohenD',
    statsEffectNonParametric: 'rankBiserial',
    statsAlternative: 'two-sided',
    statsCiLevel: 0.90,
    statsCorrection: 'none',
    ...overrides
  });
}

test('a one-sample effect has the same d_z estimand in its table, report and persisted analysis spec', () => {
  const model = boxReport({ statsMode:'oneSample', selection:sampleGroups(1) });
  assert.equal(model.ok, true);
  const table = model.tables.find(table => /One-sample t-tests/.test(table.caption));
  assert.ok(table.columns.some(column => column.label === "Effect (Cohen's d (d_z))"));
  assert.equal(model.effectReporting.primaryEstimator, "Cohen's d (d_z)");
  assert.equal(model.report.analysisSpec.primaryEffect, "Cohen's d (d_z)");
  assert.match(model.report.methodsText, /Cohen's d \(d_z\)/);
  assert.match(model.report.methodsText, /one-sample design/);
  assert.match(model.report.methodsText, /mean exceeds H₀/);
  assert.doesNotMatch(model.report.methodsText, /independent design|A > B within pairs/);
});

test('omnibus effects are the primary report estimand, not the pairwise d/r family', () => {
  for(const [method, overrides, expected] of [
    ['anova', { statsTest:'parametric' }, 'η²'],
    ['kruskal', { statsTest:'nonparametric', statsNonParametricVariant:'kruskalWallis' }, 'ε²'],
    ['friedman', { statsTest:'nonparametric', statsNonParametricVariant:'friedman', statsPaired:true }, "Kendall's W"]
  ]){
    const model = boxReport({ selection:sampleGroups(3), ...overrides });
    assert.equal(model.ok, true, method);
    const summary = model.tables.find(table => table.caption === 'Overall test summary');
    assert.ok(summary.rows.some(row => row.metric === `Effect (${expected})`), method);
    assert.equal(model.report.analysisSpec.primaryEffect, expected, method);
    assert.equal(model.effectReporting.primaryEstimator, expected, method);
    assert.match(model.report.methodsText, /Omnibus magnitude/, method);
    assert.ok(!model.report.methodsText.includes('Effect sizes were reported only for the executed test: Cohen'), method);
  }
});

test('an unavailable two-sample rank shift is never replaced with a mean difference', () => {
  const model = boxReport({
    statsTest:'nonparametric',
    statsNonParametricVariant:'mannWhitney',
    selection:sampleGroups(2, 501)
  });
  assert.equal(model.ok, true);
  const summary = model.tables.find(table => table.caption === 'Overall test summary');
  assert.ok(summary);
  assert.ok(!summary.rows.some(row => /Hodges–Lehmann|Mean difference/.test(row.metric)));
  assert.ok(summary.footnotes.some(note => /250000 pairwise differences/.test(note)));
  assert.ok(!summary.rows.some(row => /^90% CI/.test(row.metric)));
});

test('oversized rank-based post-hoc contrasts disclose missing shift instead of misreporting mean', () => {
  const model = boxReport({
    statsTest:'nonparametric',
    statsNonParametricVariant:'kruskalWallis',
    selection:sampleGroups(3, 501)
  });
  assert.equal(model.ok, true);
  const table = model.tables.find(table => table.caption === 'Pairwise comparisons');
  assert.ok(table);
  assert.equal(table.columns.find(col => col.key === 'difference').label, 'Hodges–Lehmann shift');
  assert.ok(table.rows.every(row => row.difference === '-' && row.ci === '-'));
  assert.ok(table.footnotes.some(note => /never a substituted mean difference/.test(note)));
});

test('two-group parametric and rank tests keep mutually exclusive effect families', () => {
  const parametric = boxReport();
  const ranked = boxReport({ statsTest:'nonparametric', statsNonParametricVariant:'mannWhitney' });
  for(const [model, expected, forbidden] of [
    [parametric, "Cohen's d (d_s)", /rank-biserial/i],
    [ranked, "Rank-biserial (Cliff's δ)", /Cohen's d/i]
  ]){
    const table = model.tables.find(table => table.caption === 'Overall test summary');
    assert.ok(table.rows.some(row => row.metric === `Effect (${expected})`));
    assert.ok(!table.rows.some(row => forbidden.test(String(row.metric))));
    assert.equal(model.report.analysisSpec.primaryEffect, expected);
  }
});

test('paired effects identify d_z, while lognormal analysis reports the original-scale ratio', () => {
  const paired = boxReport({ statsPaired:true, selection:[
    {index:0,label:'A',values:[9, 10, 11, 13, 14, 15, 17]},
    {index:1,label:'B',values:[2, 5, 5, 6, 7, 8, 9]}
  ] });
  assert.equal(paired.ok, true);
  const pairedSummary = paired.tables.find(table => table.caption === 'Overall test summary');
  assert.ok(pairedSummary.rows.some(row => row.metric === "Effect (Cohen's d (d_z))"));
  assert.equal(paired.report.analysisSpec.primaryEffect, "Cohen's d (d_z)");

  const log = boxReport({ statsParametricVariant:'lognormalClassic', selection:[
    {index:0,label:'A',values:[1.2, 1.4, 1.7, 1.8, 2.1, 2.4]},
    {index:1,label:'B',values:[2.2, 2.4, 2.7, 3.0, 3.2, 3.7]}
  ] });
  assert.equal(log.ok, true);
  const logSummary = log.tables.find(table => table.caption === 'Overall test summary');
  assert.ok(logSummary.rows.some(row => row.metric === 'Geometric mean ratio (A/B)'));
  assert.ok(!logSummary.rows.some(row => /Effect \(Cohen/.test(String(row.metric))));
  assert.equal(log.report.analysisSpec.reportingScale, 'geometric-mean-ratio');
});

test('rank effect estimator name and dominance direction agree with the numeric value', () => {
  const low = [1,2,2,3];
  const high = [2,3,4,4];
  const model = boxReport({ statsTest:'nonparametric',statsNonParametricVariant:'mannWhitney',selection:[
    {index:0,label:'A',values:low}, {index:1,label:'B',values:high}
  ] });
  assert.equal(model.ok, true);
  const table = model.tables.find(item => item.caption === 'Overall test summary');
  const effect = table.rows.find(row => /Cliff's δ/.test(row.metric));
  assert.ok(effect);
  assert.ok(Number(effect.value) < 0, 'A is stochastically smaller than B');
  const meta = boxStatsModel.resolveEffectOptionMeta('rankBiserial', {paired:false});
  assert.match(meta.tooltip, /P\(A > B\) − P\(A < B\)/);
  const data = boxStatsModel.computeEffectSizeMetrics(low, high, {paired:false});
  assert.ok(data && typeof data === 'object');
});

test('the two Prism and default quartile algorithms are explicit and distinct', () => {
  const data = [1,2,3,4,5,6,7,8];
  const prism = boxStatsModel.computeTraceSummary(data, {quartileMethod:'prism'});
  const linear = boxStatsModel.computeTraceSummary(data, {quartileMethod:'linear'});
  assert.notEqual(prism.q1, linear.q1);
  assert.notEqual(prism.q3, linear.q3);
  assert.ok(prism.q1 < linear.q1);
  assert.ok(prism.q3 > linear.q3);
});
