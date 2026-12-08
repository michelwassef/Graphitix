'use strict';

// External Prism-authored fixtures only. The production importer and numerical
// engines compute results; the saved native results are read solely as oracles.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
global.jStat = require('../libs/jstat.min.js').jStat;
for (const name of ['summaryData', 'stats', 'boxStatsModel', 'regression']) {
  require('../js/shared/' + name + '.js');
}
const { tableImport, summaryData, prismAnalyses, boxStatsModel, regressionTools } = global.Shared;
const names = [
  'bar-average-data', 'bar-average-data-t-test', 'bar-average-data-welch-t-test',
  'bar-average-data-one-way-ANOVA-with-Tukey', 'bar-2way-ANOVA-2',
  'XY-linear-regression', 'XY-4PL'
];
let checked = 0;
function near(actual, expected, label, relative = 1e-7, absolute = 1e-12) {
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected), label + ': missing numerical value');
  assert.ok(Math.abs(actual - expected) <= absolute + relative * Math.abs(expected),
    label + ': Graphitix=' + actual + ', Prism=' + expected);
  checked++;
}
function onlyValue(record) {
  const values = Object.values(record);
  assert.equal(values.length, 1, 'Expected one native model parameter');
  return values[0].value;
}
async function nativeResults(zip, id) {
  const member = zip.file('analyses/' + id + '/results.json');
  assert.ok(member, 'No native results for imported analysis ' + id);
  const content = JSON.parse(await member.async('string')).content;
  assert.equal(content.status.error, 'VALID');
  return content;
}
function comparePair(pair, native, label) {
  assert.ok(pair, label + ': missing comparison');
  near(pair.diff ?? pair.difference, native.meansDifference ?? native.difference, label + ' difference');
  near(Math.abs(pair.stat ?? pair.statistic), native.statistic ?? native.t, label + ' statistic');
  near(pair.df, native.df, label + ' df');
  near(pair.adjP, native.pValueAdjusted?.value ?? native.pValue?.value, label + ' p');
  const ci = native.meansDifferenceCI ?? native.confidenceIntervalOfDifference;
  near(pair.ciLow, ci.lower, label + ' lower CI');
  near(pair.ciHigh, ci.upper, label + ' upper CI');
}
function nativePairs(tests) {
  return Object.values(tests).flatMap(first => Object.values(first.value).map(second => ({
    first: first.id, second: second.id, value: second.value
  })));
}
async function checkCategorical(plan, snapshot, zip) {
  const definition = plan.prismPreferredAnalysis;
  assert.equal(definition?.status, 'supported');
  const native = await nativeResults(zip, definition.id);
  const grouped = plan.schema.layout === 'grouped';
  const moments = [...summaryData.createSourceReader(plan.schema).records(plan.matrix, snapshot.isExcluded)];
  const twoSample = definition.analysisClass === 'T_TESTS_AND_NONPARAMETRIC';
  const selection = grouped ? {} : {
    selection: (twoSample ? prismAnalyses.orderedNativeTwoSampleColumns(definition) : definition.sourceColumnIndexes)
      .map(index => ({ index, label: plan.matrix[0][index],
        moments: summaryData.meanMoments(moments.find(m => m.firstColumn === index).record) }))
  };
  const model = boxStatsModel.computeBoxStatsModel({
    inputKind: 'summary', mode: grouped ? 'grouped' : 'single', ...definition.settings,
    statsParametricVariant: definition.settings.statsPairwiseParametricVariant, statsAlpha: 0.05,
    ...selection,
    ...(grouped ? { grouped: { ...definition.settings.groupedStats, data: summaryData.groupedMeanInput(snapshot) } } : {})
  });
  assert.equal(model.ok, true, model.message);
  if (twoSample) {
    const test = native.unpairedTTestModel ?? native.welchTTestModel;
    const statistic = test.unpairedTTest ?? test.welchTTest;
    const pair = model.pairs[0];
    assert.equal(model.pairs.length, 1);
    const ids = plan.analysisSource.datasetIds;
    assert.equal(ids[pair.ai], native.descriptiveStatistics.sample1.id.col.uid);
    assert.equal(ids[pair.bi], native.descriptiveStatistics.sample2.id.col.uid);
    comparePair(pair, { ...statistic, ...test.differenceOfMeans }, 'two-sample');
    return;
  }
  const anova = native.ordinaryAnovaModel;
  assert.ok(anova, 'Expected ordinary ANOVA');
  const pairs = nativePairs(anova.multipleComparisons.tests);
  const ids = plan.analysisSource.datasetIds;
  if (grouped) {
    const factorial = model.tables.find(table => table.section === 'summary').factorial;
    const mapping = { group: 'colFactor', condition: 'rowFactor', interaction: 'rowFactorVsColFactor' };
    for (const [effect, key] of Object.entries(mapping)) {
      const actual = factorial.effects[effect], expected = anova.anovaTable[key];
      near(actual.ss, expected.ss, effect + ' SS');
      near(actual.df, expected.df, effect + ' df');
      near(actual.f, expected.fTest.f, effect + ' F');
      near(actual.p, expected.fTest.pValue.value, effect + ' p');
    }
    near(factorial.residualSS, anova.anovaTable.residual.ss, 'residual SS');
    near(factorial.residualDf, anova.anovaTable.residual.df, 'residual df');
    const comparisons = model.tables.find(table => table.section === 'comparisons').rows;
    assert.equal(comparisons.length, pairs.length);
    for (const pair of pairs) {
      // This reference uses one comparison of two groups within each row.
      assert.equal(ids[0], pair.first.col.uid);
      assert.equal(ids[1], pair.second.col.uid);
      assert.equal(pair.first.row.idx, pair.second.row.idx);
      comparePair(comparisons.find(row => row.familyKey === 'condition:' + pair.first.row.idx),
        pair.value, 'condition ' + pair.first.row.idx);
    }
  } else {
    const expected = anova.anovaTable.colFactor.fTest;
    near(model.overall.F, expected.f, 'one-way F');
    near(model.overall.df1, expected.dfNumerator, 'one-way numerator df');
    near(model.overall.df2, expected.dfDenominator, 'one-way denominator df');
    near(model.overall.p, expected.pValue.value, 'one-way p');
    assert.equal(model.pairs.length, pairs.length);
    for (const pair of pairs) {
      comparePair(model.pairs.find(row => ids[row.ai] === pair.first.col.uid && ids[row.bi] === pair.second.col.uid),
        pair.value, 'pair ' + pair.first.col.idx + '/' + pair.second.col.idx);
    }
  }
}
async function checkXY(plan, snapshot, zip) {
  const component = plan.graph.component;
  const { batch } = prismAnalyses.planXYOwnerImport(plan, component, plan.matrix, snapshot);
  assert.equal(batch?.status, 'supported');
  const controls = batch.regression.controls;
  const definition = plan.prismAnalyses.find(item => item.engine === 'regression');
  assert.ok(definition, 'Missing imported regression definition');
  const native = await nativeResults(zip, definition.id);
  const input = summaryData.xyMeanInput(snapshot, component);
  const result = regressionTools.fitSummarySeries(input.series.map(series => ({ ...series, sourceIndex: series.datasetIndex })), {
    mode: controls.regressionMode, method: controls.fitMethod,
    fitSpec: { xScale: controls.doseResponseXScale, parameterConfidenceMethod: controls.parameterConfidenceMethod, alpha: 0.05 }
  });
  assert.equal(result.ok, true);
  assert.equal(result.models.size, Object.keys(native.models).length);
  for (const entry of Object.values(native.models)) {
    const index = plan.analysisSource.datasetIds.indexOf(entry.id.col.uid);
    assert.notEqual(index, -1, 'Unknown native dataset');
    const actual = result.models.get(index);
    assert.equal(actual?.ok, true);
    const nonlinear = !entry.value.model;
    const expected = entry.value.model ?? entry.value;
    const tolerance = nonlinear ? 5e-5 : 1e-7;
    const goodness = expected.goodnessOfFit;
    near(actual.metrics.degreesOfFreedom, goodness.df, 'regression df');
    near(actual.metrics.sse, nonlinear ? onlyValue(goodness.ss) : goodness.lfv, 'regression SSE', tolerance);
    near(actual.metrics.r2, nonlinear ? onlyValue(goodness.r2) : goodness.r2, 'regression R2', tolerance);
    near(actual.metrics.syx, goodness.syx, 'regression residual SD', tolerance);
    const parameters = nonlinear ? ['Bottom', 'Top', 'IC50', 'HillSlope', 'logIC50'] : ['Slope', 'Y-intercept'];
    for (const name of parameters) {
      const nativeParameter = nonlinear ? onlyValue(expected.parameters[name]) : expected.parameters[name];
      const term = ({ 'Y-intercept': 'Intercept', logIC50: 'LogIC50' })[name] ?? name;
      const parameter = actual.coefficientStats.find(item => item.term === term);
      assert.ok(parameter, 'Missing ' + term);
      near(parameter.estimate, nativeParameter.estimate, term + ' estimate', tolerance);
      if (typeof nativeParameter.se === 'number') near(parameter.standardError, nativeParameter.se, term + ' SE', tolerance);
      near(parameter.ciLow, nativeParameter.ci.lower, term + ' CI lower', tolerance);
      near(parameter.ciHigh, nativeParameter.ci.upper, term + ' CI upper', tolerance);
    }
  }
}
(async () => {
  const directory = process.argv[2];
  assert.ok(directory, 'Usage: node scripts/test-prism-summary-native-parity.cjs PRISM_FIXTURE_DIRECTORY');
  const legacy = process.argv.includes('--pzfx');
  if (legacy) global.DOMParser = new (require('jsdom').JSDOM)().window.DOMParser;
  for (const name of names) {
    const file = path.join(directory, name + '.prism');
    const { result, errors } = await inspectFile(file);
    assert.deepEqual(errors, [], name);
    const views = tableImport.planPrismWorkspaceImport(result).views.filter(view => view.summaryPlan?.graph);
    assert.equal(views.length, 1, name + ': expected one supported native graph');
    const plan = views[0].summaryPlan;
    assert.equal(plan.schema.format.center, 'mean');
    assert.equal(plan.schema.format.uncertainty, 'sd');
    assert.equal(plan.schema.format.sampleSize, true);
    const snapshot = summaryData.analysisSnapshot(plan.schema, plan.matrix, plan.exclusions);
    const zip = await global.JSZip.loadAsync(await fs.readFile(file));
    const previous = checked;
    if (plan.schema.layout === 'xy') await checkXY(plan, snapshot, zip);
    else if (name !== 'bar-average-data') await checkCategorical(plan, snapshot, zip);
    console.log('PASS ' + name + ' (' + (checked - previous) + ' numerical comparisons)');
    if (legacy) {
      const { result: legacyResult, errors: legacyErrors } = await inspectFile(path.join(directory, name + '.pzfx'));
      assert.deepEqual(legacyErrors, [], name + ' PZFX');
      const legacyPlans = tableImport.planPrismWorkspaceImport(legacyResult).views.filter(view => view.summaryPlan);
      assert.equal(legacyPlans.length, 1, name + ' PZFX: expected one typed table');
      const legacyPlan = legacyPlans[0].summaryPlan;
      assert.deepEqual(legacyPlan.schema, plan.schema);
      // Empty native dataset names receive transport-specific display defaults;
      // compare every actual data and condition-label cell, not those defaults.
      assert.deepEqual(legacyPlan.matrix.slice(1), plan.matrix.slice(1));
      console.log('PASS ' + name + ' PZFX data parity (' + (legacyPlan.graph ? 'graph admitted' : 'data only') + ')');
    }
  }
  console.log('PASS ' + names.length + ' authentic projects, ' + checked + ' numerical comparisons');
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
