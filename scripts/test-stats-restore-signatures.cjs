'use strict';
// Cross-component statistics recovery invariant. No browser or Prism installation required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

global.window = global;
global.Shared = {};
require('../js/shared/componentLifecycle.js');

const matches = Shared.componentLifecycle.matchesComputedResultSignature;
assert.equal(typeof matches, 'function');
assert.equal(matches('owner-A:data-v1:two-sided', 'owner-A:data-v1:two-sided'), true);
for(const [saved, current] of [
  [null, null], [undefined, undefined], ['', ''],
  [null, 'owner-A:data-v1:two-sided'], ['', 'owner-A:data-v1:two-sided'],
  ['owner-A:data-v1:two-sided', 'owner-A:data-v2:two-sided'],
  ['owner-A:data-v1:two-sided', 'owner-A:data-v1:greater'],
  ['owner-A:data-v1:two-sided', 'owner-B:data-v1:two-sided'],
  [0, '0'], [{signature: 'value'}, 'value']
]){
  assert.equal(matches(saved, current), false,
    `Stored statistics must not be current for ${String(saved)} / ${String(current)}`);
}

// Check that the component integrations use the shared evidence rule; the
// browser-level computed-result/adoption behavior remains a separate test gate.
const source = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const line = source('js/components/line.js');
const scatter = source('js/components/scatter.js');
assert.match(line, /pendingRestore\.hasResults\s*&&\s*Shared\.componentLifecycle\.matchesComputedResultSignature\(pendingRestore\.signature, signature\)/);
assert.match(line, /statsState\.restorePending = null;[\s\S]*?statsState\.signature = null;\s*statsState\.lastRunVersion = 0;\s*statsState\.hasResults = false;/);
assert.match(scatter, /signatureMatches\(pendingRestore\.contextSignature, signature\)/);
assert.match(scatter, /signatureMatches\(pendingRestore\.precomputedSignature, getScatterStatsControlSignature\(\)\)/);
assert.match(scatter, /const changed = signature !== \(statsState\.contextSignature \|\| null\)\s*\|\| \(!!pendingRestore && !restoreMatchesCurrent\)/);

const survival = source('js/components/survival.js');
assert.match(survival, /const signatureMatches = Shared\.componentLifecycle\.matchesComputedResultSignature;/);
assert.match(survival, /signatureMatches\(savedStats\?\.analysisSignature, statsAnalysisSignature\)/);
assert.match(survival, /if\(!reusedSavedStats && !calculateStatistics && savedStats\)/);
assert.doesNotMatch(survival, /!savedStats\.analysisSignature\s*&&\s*\(savedStats\.logRank/,
  'Survival must never authenticate unsigned legacy results by assigning a new signature');

const roc = source('js/components/roc.js');
assert.match(roc, /const statsSignatureMatches = Shared\.componentLifecycle\.matchesComputedResultSignature\(/);
assert.doesNotMatch(roc, /!state\.statsPanelSignature \|\| state\.statsPanelSignature === expectedAnalysisSignature/);
const rocRestore = roc.slice(roc.indexOf('const statsSignatureMatches = Shared.componentLifecycle.matchesComputedResultSignature('));
assert.ok(rocRestore.indexOf('if(!statsSignatureMatches){') < rocRestore.indexOf('const statsOwnerRefs ='),
  'ROC owner state must be invalidated before checking whether stats DOM is mounted');
assert.match(roc, /const intervalPlan = resolveRocIntervalPlan\(statsOwnerSession,/);
assert.match(roc, /alpha: decisionAlpha,\s*intervalPlan/);
assert.match(roc, /intervalPlan\s*\n\s*}\);\s*if\(statsOwnerSession\?\.results\?\.curveEstimates\?\.signature !== expectedAnalysisSignature[\s\S]*?const statsSignatureMatches/);

// Native Prism options affect the ROC signature just as native observations do.
// An unsigned, old-confidence-level or nonnative report cannot authenticate a
// cached result belonging to a different set of analysis parameters.
global.Components = {};
require('../js/shared/numericMoments.js');
require('../js/components/roc.js');
const buildRocSignature = global.Components.roc.__testHooks.buildAnalysisSignature;
const rocOptions = {
  data: [['Label', 'Prediction'], [1, 0.8], [0, 0.2]], graphType: 'roc',
  positiveClass: 1, negativeClass: 0, scoreDirection: 'higher',
  singleRocPMethod: 'auto', diffMethod: 'delong', alpha: 0.1
};
const prismOptions = {
  alpha: 0.1, profiles: [{ rateCiMethod: 'wilson', aucCiMethod: 'normal' }]
};
const signedRoc = buildRocSignature({ ...rocOptions, intervalPlan: prismOptions });
assert.equal(matches(signedRoc, buildRocSignature({ ...rocOptions, intervalPlan: prismOptions })), true);
assert.equal(matches(signedRoc, buildRocSignature({ ...rocOptions, alpha: 0.05, intervalPlan: prismOptions })), false);
assert.equal(matches(signedRoc, buildRocSignature(rocOptions)), false);
assert.equal(matches('', signedRoc), false);

// ROC deliberately retains the independent inference cache when the curve
// estimates redraw. A signed descriptive panel cannot authenticate stale tests.
const rocHooks = Components.roc.__testHooks;
const single = { selectedSingleTest: true, selectedPair: false };
const pair = { selectedSingleTest: false, selectedPair: true };
const both = { selectedSingleTest: true, selectedPair: true };
const options = { ...rocOptions,
  data: [['Model A', '', 'Label', 'Model B'], [0.8, null, 1, 0.6], [0.2, null, 0, 0.4]],
  compareSelection: '0,1', intervalPlan: prismOptions };
const ownerFor = (settings, results) => {
  const signature = buildRocSignature(settings);
  return { state: { analysisSignature: signature, statsPanelSignature: signature }, results };
};
const inference = { signature: rocHooks.buildSingleCurveSignature(options),
  curves: [{ index: 0, name: 'Model A', aucUncertainty: { pValue: 0.1 } }] };
const labels = options.data.slice(1).map(row => row[2]);
const pairs = column => rocHooks.buildCanonicalAnalysisPairs(labels, options.data.slice(1).map(row => row[column]), options);
const comparison = { ...options, signature: rocHooks.buildCompareSignature({ ...options, pairsA: pairs(0), pairsB: pairs(3) }),
  result: { diff: 0.1, p: 0.2 }, displayText: 'comparison' };
const results = { singleCurveInference: inference, compareResult: comparison };
const current = (settings, selection, model = results) => rocHooks.hasCurrentHypothesisResults(ownerFor(settings, model), selection);
assert.equal(current(options, single), true);
assert.equal(current(options, pair), true);
assert.equal(current(options, both), true);
assert.equal(current(options, both, { singleCurveInference: inference }), false);
assert.equal(current(options, both, { compareResult: comparison }), false);
assert.equal(current({ ...options, data: [options.data[0], [0.9, null, 1, 0.6], options.data[2]] }, single), false);
assert.equal(current({ ...options, data: [options.data[0], [0.9, null, 1, 0.6], options.data[2]] }, pair), false);
assert.equal(current({ ...options, data: options.data.slice(0, 2) }, both), false);
assert.equal(current({ ...options, singleRocPMethod: 'asymptotic' }, single), false);
assert.equal(current({ ...options, intervalPlan: { ...prismOptions, alpha: 0.2 } }, single), true);
assert.equal(current({ ...options, intervalPlan: { ...prismOptions, alpha: 0.2 } }, pair), false);
assert.equal(current({ ...options, compareSelection: '1,0' }, pair), false);
assert.equal(current(options, single, { singleCurveInference: { ...inference, signature: '' } }), false);
assert.equal(rocHooks.hasCurrentHypothesisResults({ ...ownerFor(options, results), state: { analysisSignature: signedRoc, statsPanelSignature: '' } }, both), false);

const pie = source('js/components/pie.js');
assert.match(pie, /const validRestore = signatureMatches\(restored\.contextSignature, signature\)/);
assert.match(pie, /verifiedResults = matches\(config\.stats\.contextSignature, signature\)/);
assert.match(pie, /const owner = payloadSession \|\| getActivePieSessionForState\(\);\s*if\(!refreshLegacyPieReport\(dataModel, config\.stats, owner\)\)\{\s*statsState\.contextSignature = signature;\s*discardUnverifiedPieStats\(owner\)/);
assert.match(pie, /if\(!matches\(saved\.contextSignature, legacySignature\) \|\| !matches\(saved\.lastRunSignature, legacySignature\)\) return false;/);
assert.match(pie, /matches\(statsState\.lastRunSignature, signature\)/);
assert.match(pie, /if\(stats\.contextSignature !== signature\)\{[\s\S]*?discardUnverifiedPieStats\(statsContext\.owner\)/);
const hist = source('js/components/hist.js');
assert.match(hist, /signatureMatches\(existingStatsPanelModel\.analysisSignature, analysisSignature\)/);
assert.doesNotMatch(hist, /legacyStatsCanBeBound/,
  'Histogram must not certify a legacy report merely because it lacks its original signature');
console.log('Statistics recovery: shared-signature cases and Line/Scatter/Survival/ROC/Pie/Histogram wiring, native ROC option signatures passed.');
