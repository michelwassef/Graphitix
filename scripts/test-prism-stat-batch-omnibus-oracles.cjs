'use strict';
// Offline *engine* parity against already-calculated, unmodified Prism seeds.
// No Prism numerical results enter a Graphitix model, import or result cache.
// ANOVA post-hoc/omnibus combination is NOT certified here.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');
global.Shared = {};
global.jStat = require('../libs/jstat.min.js');
require('../js/shared/stats.js');
require('../js/shared/boxStatsModel.js');
const root = process.argv[2] || process.env.PRISM_ATLAS_ROOT;
if(!root){
  console.error('Usage: node scripts/test-prism-stat-batch-omnibus-oracles.cjs <extracted-atlas-root>');
  process.exit(2);
}
const samples = ['portfolio-box-and-whiskers-with-asterisks',
  'user-dna-methylation-fractions', 'user-testnew2'];
function close(actual, expected, metric){
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected), `${metric}: non-finite`);
  const diff = Math.abs(actual - expected);
  assert.ok(diff <= Math.max(1e-11 * Math.abs(expected), 1e-11 * Math.abs(actual), 1e-250),
    `${metric}: ${actual} vs native ${expected}`);
}
async function evaluateSource(file){
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const json = name => zip.file(name).async('string').then(JSON.parse);
  let count = 0;
  for(const name of Object.keys(zip.files).filter(n => /^analyses\/[^/]+\/parameters.json$/.test(n))){
    const parameters = await json(name);
    const design = parameters?.content?.experimentalDesign;
    if(!['ORDINARY_ANOVA','KRUSKAL_WALLIS_TEST'].includes(design)) continue;
    const uid = name.split('/')[1];
    const analysis = await json(`analyses/${uid}/sheet.json`);
    if(analysis.isCalculated !== true) continue;
    const sheetUid = analysis.inputSheets?.[0]?.uid;
    const table = (await json(`data/sheets/${sheetUid}/sheet.json`)).table;
    if(table.format !== 'column' || table.dataFormat !== 'y_single') continue;
    const raw = (await zip.file(`data/tables/${table.uid}/data.csv`).async('string'))
      .trim().split(/\r?\n/).map(line => line.split(',').map(s => {
        if(!s.trim()) return null;
        const number = Number(s.trim());
        assert.ok(Number.isFinite(number), 'Unexpected nonnumeric source fixture');
        return number;
      }));
    const selection = analysis.inputDataSets.map(({uid: datasetUid,title}) => {
      const index = table.dataSets.indexOf(datasetUid);
      assert.ok(index >= 0, 'Prism source UUID must resolve');
      const values=[];
      const rowIndices=[];
      raw.forEach((row,i) => {
        const v = row[index];
        if(v !== null){values.push(v);rowIndices.push(i+1);}
      });
      return { index, label:title, values, rowIndices };
    });
    const model = Shared.boxStatsModel.computeBoxStatsModel({
      mode:'single', selection,
      statsTest:design === 'ORDINARY_ANOVA' ? 'parametric' : 'nonparametric',
      statsMode:'all', statsPaired:false,
      statsParametricVariant:'classic', statsNonParametricVariant:'kruskalWallis',
      statsPostHoc:design === 'ORDINARY_ANOVA' ? 'tukey' : 'dunn',
      statsCorrection:'none', statsAlpha:0.05, statsCiLevel:0.95,
      statsOutlierMode:'none'
    });
    assert.equal(model.ok,true,`${uid} engine failure`);
    const stored = (await json(`analyses/${uid}/results.json`)).content;
    if(design === 'ORDINARY_ANOVA'){
      const oracle = stored.ordinaryAnovaModel?.anovaTable?.colFactor?.fTest;
      assert.equal(oracle?.status,'VALID');
      close(model.overall.F,oracle.f,`${uid}.F`);
      close(model.overall.df1,oracle.dfNumerator,`${uid}.df1`);
      close(model.overall.df2,oracle.dfDenominator,`${uid}.df2`);
      close(model.overall.p,oracle.pValue.value,`${uid}.p`);
    }else{
      const oracle = stored.kruskalWallisTestModel?.kruskalWallisTest;
      assert.equal(oracle?.status,'VALID');
      close(model.overall.H,oracle.statistic,`${uid}.H`);
      close(model.overall.df+1,oracle.levelCount,`${uid}.groupCount`);
      close(model.overall.p,oracle.pValue.value,`${uid}.p`);
    }
    count++;
  }
  return count;
}
(async()=>{
  let count=0;
  for(const sample of samples){
    const file=path.join(root,'seeds',sample,'baseline.prism');
    const n=await evaluateSource(file);
    assert.ok(n>0,`No suitable native calculated omnibus analysis in ${sample}`);
    console.log(`${sample}: ${n} authentic omnibus numeric oracle(s) PASS`);
    count+=n;
  }
  console.log(`${count} ordinary ANOVA/Kruskal–Wallis engine-only oracles PASS (import/post-hoc not certified)`);
})().catch(error=>{ console.error(error.stack || error); process.exitCode=1; });
