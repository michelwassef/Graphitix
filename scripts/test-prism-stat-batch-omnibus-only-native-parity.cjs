'use strict';
// Shared-engine *omnibus-only* contract, checked against genuinely calculated
// Prism oracles from column tables. Native XY NO_TESTS imports are intentionally
// NOT certified here: Box requires a separate native source projection.
// Stored Prism result numbers are read only after the Graphitix calculation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');
global.window = global;
global.Shared = {};
global.jStat = require('../libs/jstat.min.js');
require('../js/shared/stats.js');
require('../js/shared/boxStatsModel.js');
const root = process.argv[2] || process.env.PRISM_ATLAS_ROOT;
if(!root){
  console.error('Usage: node scripts/test-prism-stat-batch-omnibus-only-native-parity.cjs <atlas-root>');
  process.exit(2);
}
const seeds = [
  'portfolio-box-and-whiskers-with-asterisks',
  'user-dna-methylation-fractions',
  'user-testnew2'
];
const close = (actual, expected, label) => {
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected), `${label}: nonfinite`);
  assert.ok(Math.abs(actual - expected) <= Math.max(1e-10, 2e-10*Math.abs(expected)),
    `${label}: ${actual} (Graphitix) != ${expected} (Prism)`);
};
function engine(selection, design, overrides = {}){
  return Shared.boxStatsModel.computeBoxStatsModel({
    mode:'single', selection,
    statsMode:'all', statsTest:design === 'ORDINARY_ANOVA' ? 'parametric' : 'nonparametric',
    statsPaired:false, statsParametricVariant:'classic',
    statsNonParametricVariant:'kruskalWallis',
    statsPostHoc:design === 'ORDINARY_ANOVA' ? 'tukey' : 'dunn',
    statsCorrection:'bonferroni', statsAlpha:0.05,
    statsRunOmnibus:true, statsRunPairwise:false,
    ...overrides
  });
}
function checkNoPairs(model, label){
  assert.equal(model.ok, true, `${label}: ${model.message}`);
  assert.ok(model.overall && model.omnibusAnalysis, `${label}: omnibus missing`);
  assert.equal(model.pairs.length, 0);
  assert.equal(model.correctionCount, 0);
  assert.equal(model.effectiveComparisonMethod, 'none');
  assert.equal(model.effectiveAnalysisSpec.comparisonScope, 'none');
  assert.equal(model.effectiveAnalysisSpec.configuredCorrection, 'none');
  assert.equal(model.effectiveAnalysisSpec.correctionFamilySize, 0);
  assert.equal(model.effectiveAnalysisSpec.pairwiseTest, null);
  assert.equal(model.effectiveAnalysisSpec.pairwiseAnalysisId, null);
  assert.equal(model.effectiveAnalysisSpec.ciType, null);
  assert.equal(model.effectiveAnalysisSpec.primaryAnalysisId, model.omnibusAnalysis.id);
  assert.equal(model.report.analysisSpec.runOmnibus, true);
  assert.equal(model.report.analysisSpec.pairwiseAnalysisId, null);
  assert.ok(!model.report.methodsText.includes('Tukey'), `${label}: no Tukey claimed`);
  assert.ok(!model.report.methodsText.includes('Dunn '), `${label}: no Dunn claimed`);
  assert.ok(model.tables.some(table => table.caption === 'Overall test summary'));
  assert.ok(model.tables.every(table => table.section !== 'comparisons'));
}
async function checkSeed(seed){
  const archive = await JSZip.loadAsync(fs.readFileSync(path.join(root, 'seeds', seed, 'baseline.prism')));
  const json = file => archive.file(file).async('string').then(JSON.parse);
  let checked = 0;
  for(const file of Object.keys(archive.files).filter(file => /^analyses\/[^/]+\/parameters.json$/.test(file))){
    const params = await json(file);
    const design = params.content?.experimentalDesign;
    if(!['ORDINARY_ANOVA','KRUSKAL_WALLIS_TEST'].includes(design)) continue;
    const uid = file.split('/')[1];
    const analysis = await json(`analyses/${uid}/sheet.json`);
    if(analysis.isCalculated !== true) continue;
    const sourceSheet = await json(`data/sheets/${analysis.inputSheets[0].uid}/sheet.json`);
    const sourceTable = sourceSheet.table;
    if(sourceTable.format !== 'column' || sourceTable.dataFormat !== 'y_single') continue;
    const csv = (await archive.file(`data/tables/${sourceTable.uid}/data.csv`).async('string'))
      .trim().split(/\r?\n/).map(row => row.split(',').map(value => value.trim() === '' ? null : Number(value)));
    const selection = analysis.inputDataSets.map(({ uid: datasetUid, title }) => {
      const index = sourceTable.dataSets.indexOf(datasetUid);
      assert.ok(index >= 0, 'Native dataset UUID must bind to source');
      const values=[],rowIndices=[];
      csv.forEach((row,i) => {
        const value=row[index];
        if(value != null){
          assert.ok(Number.isFinite(value));
          values.push(value);rowIndices.push(i+1);
        }
      });
      return { index, label:title, values, rowIndices };
    });
    const model = engine(selection,design);
    checkNoPairs(model, `${seed}/${uid}`);
    const oracle = (await json(`analyses/${uid}/results.json`)).content;
    if(design === 'ORDINARY_ANOVA'){
      const f=oracle.ordinaryAnovaModel?.anovaTable?.colFactor?.fTest;
      assert.equal(f?.status,'VALID');
      close(model.overall.F,f.f,`${uid}.F`);
      close(model.overall.df1,f.dfNumerator,`${uid}.df1`);
      close(model.overall.df2,f.dfDenominator,`${uid}.df2`);
      close(model.overall.p,f.pValue.value,`${uid}.p`);
    }else{
      const h=oracle.kruskalWallisTestModel?.kruskalWallisTest;
      assert.equal(h?.status,'VALID');
      close(model.overall.H,h.statistic,`${uid}.H`);
      close(model.overall.p,h.pValue.value,`${uid}.p`);
      close(model.overall.df+1,h.levelCount,`${uid}.group-count`);
    }
    const referenceOnly = engine(selection,design,{
      statsMode:'reference', statsRef:selection[0].index,
      statsParametricVariant:'classic',
      statsOmnibusParametricVariant:'classic',
      statsNonParametricVariant:design==='KRUSKAL_WALLIS_TEST' ? 'mannWhitney' : 'kruskalWallis',
      statsPostHoc:'standard'
    });
    checkNoPairs(referenceOnly,`${uid}.reference-no-pairwise`);
    close(referenceOnly.overall.F ?? referenceOnly.overall.H,
      model.overall.F ?? model.overall.H,`${uid}.independent-of-reference-scope`);
    const withPairs = engine(selection,design,{statsRunPairwise:true});
    assert.equal(withPairs.ok,true);
    assert.ok(withPairs.pairs.length > 0, 'Native Graphitix pairwise option remains available');
    close(withPairs.overall.F ?? withPairs.overall.H,
      model.overall.F ?? model.overall.H,`${uid}.independent-of-posthoc`);
    const legacy = engine(selection,design,{statsRunPairwise:null});
    assert.equal(legacy.ok,true);
    assert.equal(legacy.pairs.length,withPairs.pairs.length,
      'Legacy users retain original pairwise behavior');
    const invalid=engine(selection,design,{statsRunOmnibus:false});
    assert.equal(invalid.ok,false, 'Cannot disable all analyses');
    const changed=structuredClone(selection);
    changed[0].values[0]+=37;
    const recalculated=engine(changed,design);
    assert.equal(recalculated.ok,true);
    assert.notEqual(recalculated.overall.F ?? recalculated.overall.H,
      model.overall.F ?? model.overall.H,'Source edit must recalculate omnibus');
    const reversed=engine(selection.slice().reverse(),design);
    checkNoPairs(reversed,`${uid}.reversed`);
    close(reversed.overall.F ?? reversed.overall.H,model.overall.F ?? model.overall.H,
      `${uid}.physical-order-invariant`);
    checked++;
  }
  assert.ok(checked > 0, `No genuine column omnibus oracles in ${seed}`);
  return checked;
}
(async () => {
  let total=0;
  for(const seed of seeds) total+=await checkSeed(seed);
  // A Prism XY replicate table must not be passed off as an ordinary Box
  // column table merely because its method name says NO_TESTS.
  const xy=await JSZip.loadAsync(fs.readFileSync(path.join(root,'seeds','user-500bp-bin-95ci','baseline.prism')));
  const json = file => xy.file(file).async('string').then(JSON.parse);
  let rejected=0;
  for(const file of Object.keys(xy.files).filter(name => /^analyses\/[^/]+\/parameters.json$/.test(name))){
    const params=await json(file);
    if(params.content?.experimentalDesign!=='ORDINARY_ANOVA'
      || params.content?.postTests?.type!=='NO_TESTS') continue;
    const uid=file.split('/')[1];
    const sheet=await json(`analyses/${uid}/sheet.json`);
    assert.equal(sheet.isCalculated,true);
    const table=(await json(`data/sheets/${sheet.inputSheets[0].uid}/sheet.json`)).table;
    assert.equal(table.format,'xy');
    assert.equal(table.dataFormat,'y_replicates');
    rejected++;
  }
  assert.ok(rejected >= 1,'Expected native XY NO_TESTS contract fixture');
  console.log(`PASS: ${total} native column omnibus numeric oracles; Graphitix no-pairwise mode; ${rejected} XY NO_TESTS remain explicitly out of scope`);
})().catch(error => { console.error(error.stack || error);process.exitCode=1; });
