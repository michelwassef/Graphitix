'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {buildCases}=require('../test-support/mixedEffectsCases');
const root=path.resolve(__dirname,'..');
function generateReference(){
  const rscript=process.env.GRAPHITIX_RSCRIPT||'Rscript';
  const result=spawnSync(rscript,['--vanilla',path.join(__dirname,'mixed_effects_oracle.R')],{
    input:JSON.stringify(buildCases()),encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024
  });
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error(result.stderr||'R oracle failed');
  return JSON.parse(result.stdout);
}
module.exports={generateReference};
if(require.main===module){
  if(process.argv.includes('--test')){
    const test=spawnSync(process.execPath,[require.resolve('jest/bin/jest'),'--runInBand','--selectProjects','statistical-oracle','--runTestsByPath','__tests__/statistical-oracle/stats.mixedEffects.reml.test.js'],{
      cwd:root,env:{...process.env,GRAPHITIX_REML_LIVE_ORACLE:'1'},stdio:'inherit'
    });
    if(test.error)throw test.error;
    process.exitCode=test.status??1;
  }else{
    const oracle=generateReference();
    const target=path.join(root,'__tests__/fixtures/mixed-effects-kr-oracle.json');
    fs.writeFileSync(target,JSON.stringify(oracle,null,2)+'\n');
    console.log('Generated independent R oracle for '+oracle.cases.length+' designs.');
  }
}
