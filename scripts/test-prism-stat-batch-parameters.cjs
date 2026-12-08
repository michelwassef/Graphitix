#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const Analyses = require('../js/shared/prismAnalyses.js');

const left = 'source-uuid-a', right = 'source-uuid-b';
function fixture(analysisClass, design, changes = {}){
  const two = analysisClass === 'T_TESTS_AND_NONPARAMETRIC';
  const content = two ? {
    experimentalDesign: design,
    options: { swapDirection: true, pValueTailType: 'P_VALUE_TWO_TAILED', significanceLevel: 0.05 },
    calc: { modelComparisonAIC: false, usePrattMethod: false },
    output: { significantDigitCount: 4 }
  } : {
    experimentalDesign: design,
    postTests: { type: 'PAIRWISE_TESTS', pairwiseTests: {
      pairwiseDesign: { type: 'CONTROL_VS_ALL', controlID: { col: { uid: left, idx: 0, title: 'Ctrl' } }, selectedPairIDList: [] },
      multipleComparisons: { type: 'STATISTICAL', statistical: { test: 'DUNNET', options: { significanceLevel: 0.05 } },
        fdr: { test: 'BENJAMINI_HOCHBERG', options: { discoveryLevel: 0.05 } } }
    } },
    repeatedMeasures: { method: 'GLM', assumeSphericity: false },
    residuals: { diagnostics: { heteroscedasticityTests: true } }
  };
  if(changes.options) Object.assign(content.options || (content.options = {}), changes.options);
  if(changes.postTests) content.postTests = changes.postTests;
  if(changes.extra) content.mystery = { active: true, details: [1, 2] };
  return { uid: 'analysis-1', sheet: { uid: 'analysis-1', analysisClass },
    parameters: { $id: two ? 'analyses/two_sample_tests/parameters.schema.json'
      : 'analyses/one_way_anova/parameters.schema.json', content },
    inputDatasets: [left, right], resultValues: { sentinelMustNeverBeRead: 12345 } };
}

const sample = fixture('T_TESTS_AND_NONPARAMETRIC', 'UNPAIRED_T_TEST');
const original = JSON.stringify(sample);
const unpaired = Analyses.inspectNativeStatParameters(sample);
assert.equal(unpaired.phase, 'candidate-not-executed');
assert.equal(unpaired.candidateSettings.statsPaired, false);
assert.equal(unpaired.candidateSettings.statsPairwiseParametricVariant, 'classic');
assert.equal(unpaired.candidateSettings.statsAlternative, 'two-sided');
assert.ok(!unpaired.blockers.includes('native-swapped-contrast-order-not-bound-to-box'));
assert.equal(unpaired.fields.find(entry => entry.path === 'content.options.swapDirection').target,
  'UUID-bound contrast order (reversed)');
assert.equal(JSON.stringify(sample), original, 'no native source mutation');
assert.ok(!JSON.stringify(unpaired).includes('12345'), 'saved numerical values never imported');
const repeat = Analyses.inspectNativeStatParameters(sample);
unpaired.candidateSettings.statsTest = 'hacked';
assert.equal(repeat.candidateSettings.statsTest, 'parametric', 'no owner/shared mutable candidate state');

for(const [design, family, paired, key, variant] of [
  ['WELCH_T_TEST','parametric',false,'statsPairwiseParametricVariant','welch'],
  ['PAIRED_T_TEST','parametric',true,'statsPairwiseParametricVariant','classic'],
  ['RATIO_PAIRED_T_TEST','parametric',true,'statsPairwiseParametricVariant','ratioT'],
  ['MANN_WHITNEY_TEST','nonparametric',false,'statsNonParametricVariant','mannWhitney'],
  ['WILCOXON_TEST','nonparametric',true,'statsNonParametricVariant','wilcoxonSignedRank']
]){
  const plan = Analyses.inspectNativeStatParameters(fixture('T_TESTS_AND_NONPARAMETRIC', design));
  assert.equal(plan.candidateSettings.statsTest, family);
  assert.equal(plan.candidateSettings.statsPaired, paired);
  assert.equal(plan.candidateSettings[key], variant);
}
const directional = Analyses.inspectNativeStatParameters(fixture('T_TESTS_AND_NONPARAMETRIC',
  'PAIRED_T_TEST', { options: { pValueTailType: 'P_VALUE_ONE_TAILED' } }));
assert.ok(!directional.blockers.includes('one-tailed-direction-and-group-order-must-be-verified'));
assert.equal(directional.candidateSettings.statsAlternative, 'greater');
assert.equal(directional.candidateSettings.statsCiAlternative, 'two-sided');
const unverifiedDirection = Analyses.inspectNativeStatParameters(fixture('T_TESTS_AND_NONPARAMETRIC',
  'PAIRED_T_TEST', { options: { swapDirection:false, pValueTailType:'P_VALUE_ONE_TAILED' } }));
assert.ok(unverifiedDirection.blockers.includes('one-tailed-direction-and-group-order-must-be-verified'));
assert.equal(unverifiedDirection.candidateSettings.statsAlternative, undefined);
const ks=Analyses.inspectNativeStatParameters(fixture('T_TESTS_AND_NONPARAMETRIC',
  'KOLMOGOROV_SMIRNOV_TEST'));
assert.equal(ks.candidateSettings.statsNonParametricVariant,'kolmogorovSmirnov');
assert.ok(ks.blockers.includes('ks-exact-source-observation-eligibility-pending'));
assert.equal(Analyses.inspectNativeStatParameters(fixture('T_TESTS_AND_NONPARAMETRIC', '__proto__')).candidateSettings, null);
const unknown = Analyses.inspectNativeStatParameters(fixture('T_TESTS_AND_NONPARAMETRIC',
  'UNPAIRED_T_TEST', { extra: true }));
assert.deepEqual(unknown.fields.filter(f => f.path.startsWith('content.mystery.')).map(f => f.state),
  ['review-required', 'review-required', 'review-required']);

for(const [design, paired, family] of [
  ['ORDINARY_ANOVA',false,'parametric'], ['REPEATED_MEASURES_ANOVA',true,'parametric'],
  ['FRIEDMAN_TEST',true,'nonparametric'], ['KRUSKAL_WALLIS_TEST',false,'nonparametric']
]){
  const plan = Analyses.inspectNativeStatParameters(fixture('ONE_WAY_ANOVA', design));
  assert.equal(plan.candidateSettings.statsTest, family);
  assert.equal(plan.candidateSettings.statsPaired, paired);
  assert.equal(plan.candidateSettings.referenceDatasetUid, left);
  assert.ok(plan.blockers.includes('reference-uuid-must-be-bound-to-owner-column'));
}
const tukeyInput = fixture('ONE_WAY_ANOVA', 'ORDINARY_ANOVA');
tukeyInput.parameters.content.postTests.pairwiseTests.pairwiseDesign.type = 'ALL_VS_ALL';
tukeyInput.parameters.content.postTests.pairwiseTests.multipleComparisons.statistical.test = 'TUKEY';
const tukey = Analyses.inspectNativeStatParameters(tukeyInput);
assert.equal(tukey.candidateSettings.statsPostHoc, 'tukey');
assert.equal(tukey.candidateSettings.statsMode, 'all');
assert.equal(tukey.blockers.length, 0);
assert.equal(tukey.fields.find(x => x.path.endsWith('fdr.test')).state, 'inactive-native-branch');
assert.equal(tukey.fields.find(x => x.path === 'content.repeatedMeasures.method').state, 'inactive-native-branch');
const fdrInput = fixture('ONE_WAY_ANOVA','ORDINARY_ANOVA');
fdrInput.parameters.content.postTests.pairwiseTests.multipleComparisons.type = 'FDR';
const fdr = Analyses.inspectNativeStatParameters(fdrInput);
assert.equal(fdr.candidateSettings.statsCorrection, 'bh');
assert.equal(fdr.fields.find(x => x.path.endsWith('statistical.test')).state, 'inactive-native-branch');
const unrecognized = fixture('ONE_WAY_ANOVA', 'ORDINARY_ANOVA');
unrecognized.parameters.$id = 'unexpected/schema';
assert.equal(Analyses.inspectNativeStatParameters(unrecognized).candidateSettings, null);
const rmPlan=Analyses.inspectNativeStatParameters(fixture('ONE_WAY_ANOVA','REPEATED_MEASURES_ANOVA'));
assert.equal(rmPlan.candidateSettings.statsSphericityCorrection,'greenhouse-geisser');
assert.equal(rmPlan.candidateSettings.statsPostHoc,'pairedDunnett');
assert.ok(!rmPlan.blockers.includes('repeated-measures-pairwise-calibration-not-yet-verified'));
const remlFixture=fixture('ONE_WAY_ANOVA','REPEATED_MEASURES_ANOVA');
remlFixture.parameters.content.repeatedMeasures.method='REML';
const remlPlan=Analyses.inspectNativeStatParameters(remlFixture);
assert.ok(remlPlan.blockers.includes('non-GLM-repeated-measures-method-not-equivalent-to-current-engine'));
assert.equal(remlPlan.candidateSettings.statsSphericityCorrection,undefined);
const bfFixture=fixture('ONE_WAY_ANOVA','BROWN_FORSYTHE_ANOVA');
bfFixture.parameters.content.postTests.pairwiseTests.multipleComparisons.statistical.test='DUNNET_T3';
const bfPlan=Analyses.inspectNativeStatParameters(bfFixture);
assert.equal(bfPlan.candidateSettings.statsOmnibusParametricVariant,'brownForsythe');
assert.equal(bfPlan.candidateSettings.statsPostHoc,'dunnettT3Reference');
assert.ok(!bfPlan.blockers.includes('brown-forsythe-posthoc-method-not-verified'));
assert.equal(Analyses.parameterOnlyDefinition({nativeDescriptor:bfFixture}).status,'unsupported',
  'Pass-1 candidates must never activate incompletely validated native analyses');

console.log('PASS: batch statistical parameter intent, atlas-style enums, unknowns, inactive branches, ownership and no-results policy');
