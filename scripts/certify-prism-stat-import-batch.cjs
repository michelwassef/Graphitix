#!/usr/bin/env node
'use strict';
// Read-only Prism/Graphitix statistical certification runner. This is an
// *execution of existing independent tests*, not a table of presumed support.
// An unavailable oracle makes the batch fail; known non-equivalent numerical
// profiles are identified rather than mislabeled as exact parity.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const options = process.argv.slice(2);
function option(flag, fallback = null){
  const index = options.indexOf(flag);
  return index >= 0 ? options[index+1] : fallback;
}
if(options.includes('--help') || !option('--atlas')){
  console.log('Usage: node scripts/certify-prism-stat-import-batch.cjs --atlas EXTRACTED_ATLAS_ROOT [--lane quick|numerical] [--report OUTPUT.json]');
  process.exitCode = options.includes('--help') ? 0 : 2;
}else{
  const root = path.resolve(option('--atlas'));
  const lane = option('--lane','quick');
  assert.ok(['quick','numerical'].includes(lane),'Unknown certification lane');
  const fixture = suffix => path.join(root,suffix);
  const nativeXY = fixture('seeds/user-figure-pnas/baseline.prism');
  const nativeOLS = fixture('seeds/user-e-distances-copie/baseline.prism');
  const jobs = [
    {id:'normal-cdf',command:'test-prism-shared-normal-cdf.cjs',args:[]},
    {id:'normal-quantile',command:'test-prism-normal-quantile-parity.cjs',args:[]},
    {id:'xy-source-multi-uuid',command:'test-prism-xy-stat-batch-contract.cjs',args:[root]},
    {id:'xy-spearman-native-numerics',command:'test-prism-xy-correlation-parity.cjs',args:[nativeXY]},
    {id:'xy-ols-native-numerics',command:'test-prism-xy-linear-source-plan.cjs',args:[nativeOLS]},
    {id:'parameter-audit-all-variants',command:'audit-prism-stat-parameters.cjs',
      args:['--atlas',root], isInventory:true},
    {id:'two-sample-parametric',command:'test-prism-stat-batch-native-parity.cjs',args:[root]},
    {id:'two-sample-one-sided',command:'test-prism-stat-batch-one-sided-native-parity.cjs',args:[root]},
    {id:'two-sample-expanded',command:'test-prism-stat-batch-extended-two-sample.cjs',args:[root]},
    {id:'anova-reference',command:'test-prism-stat-batch-omnibus-oracles.cjs',args:[root]},
    {id:'anova-multiple-comparison',command:'test-prism-stat-batch-pooled-corrections.cjs',args:[root]},
    {id:'friedman-exact',command:'test-prism-stat-batch-friedman-native-parity.cjs',args:[root]},
    {id:'paired-dunnett-t3-bounded',command:'test-prism-stat-batch-paired-dunnett-t3.cjs',args:[root],
      numericalParity:'nonexact-reference-T3;see-issue-ledger'}
  ];
  const selection = lane === 'quick' ? jobs.slice(0,6) : jobs;
  const hashes = Object.fromEntries([
    ['xySpearmanSource',nativeXY], ['xyRegressionSource',nativeOLS]
  ].map(([id,file]) => [id,fs.existsSync(file)
    ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null]));
  const started = Date.now();
  const results = [];
  for(const job of selection){
    const proc = spawnSync(process.execPath,[path.join(__dirname,job.command),...job.args],{
      cwd:path.resolve(__dirname,'..'),encoding:'utf8',maxBuffer:8*1024*1024,
      timeout:180000
    });
    const passed = proc.status === 0 && !proc.error;
    results.push({id:job.id,status:passed?'PASS':'FAIL',
      evidence:job.isInventory?'parameter-candidate-inventory-no-execution':
        (job.numericalParity || 'bounded-independent-regression'),
      output:((proc.stdout || '')+'\n'+(proc.stderr || '')).trim().slice(-1200),
      ...(proc.error?{error:proc.error.message}:{})});
    process.stdout.write(`${passed?'PASS':'FAIL'} ${job.id}\n`);
    if(!passed) process.stderr.write(`${results.at(-1).output}\n`);
  }
  const report = {schemaVersion:1,lane,sourceRoot:root,
    method:'sequential-source-bound-existing-engine-native-oracle-certification',
    sourceHashes:hashes,elapsedMs:Date.now()-started,
    total:results.length,passed:results.filter(row=>row.status==='PASS').length,
    failed:results.filter(row=>row.status==='FAIL').length,
    // E4 and E5 are intentionally outside this Node-only acceptance lane.
    browserReopen:'NOT_TESTED',nativeWriteback:'NOT_TESTED',tests:results};
  if(option('--report')){
    const reportPath = path.resolve(option('--report'));
    fs.mkdirSync(path.dirname(reportPath),{recursive:true});
    fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');
  }
  console.log(`Prism statistical ${lane} certification: ${report.passed}/${report.total} jobs passed; E4/E5 not claimed`);
  if(report.failed) process.exitCode = 1;
}
