'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');

global.Shared = {};
require('../js/shared/stats.js');
require('../js/shared/boxStatsModel.js');
const mannWhitney = global.Shared.boxStatsModel.mannWhitney;

function near(actual, expected, tolerance = 1e-12) {
  assert.ok(Number.isFinite(actual), `p-value must be finite: ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(Math.abs(expected), 1e-12),
    `expected ${expected}, received ${actual}`);
}

// Exhaustive tiny-sample checks, orientation, tails and unchanged defaults.
for (const [a,b,p] of [
  [[1,2],[3,4],1/3],
  [[1,2,3],[4,5,6],0.1],
  [[1,3,5,7],[2,4,6,8],0.6857142857142857]
]) {
  const exact = mannWhitney(a,b,{resamplingMode:'exact'});
  assert.equal(exact.method,'exact');
  near(exact.p,p);
  near(mannWhitney(b,a,{resamplingMode:'exact'}).p,p);
  near(mannWhitney(a,b,{resamplingMode:'exact',alternative:'less'}).p,
    mannWhitney(b,a,{resamplingMode:'exact',alternative:'greater'}).p);
  near(mannWhitney(a,b,{resamplingMode:'auto'}).p,p);
}

async function loadDataPair(file, analysisId) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const readJson = async name => JSON.parse(await zip.file(name).async('string'));
  const definition = await readJson(`analyses/${analysisId}/sheet.json`);
  const parameters = await readJson(`analyses/${analysisId}/parameters.json`);
  const inputIds = (definition.inputDataSets || []).map(item => String(item.uid || item));
  const sourceSheetId = String(definition.inputSheets?.[0]?.uid || definition.inputSheets?.[0] || '');
  const sourceSheet = await readJson(`data/sheets/${sourceSheetId}/sheet.json`);
  const sourceTableId = String(sourceSheet.table?.uid || '');
  const source = zip.file(`data/tables/${sourceTableId}/data.csv`);
  assert.ok(source && inputIds.length === 2, 'expected two native source columns');
  const positions = inputIds.map(id => sourceSheet.table.dataSets.map(String).indexOf(id));
  assert.ok(positions.every(index => index >= 0) && positions[0] !== positions[1],
    'native analysis UUIDs must resolve to distinct physical source columns');
  const groups = [[], []];
  for (const line of (await source.async('string')).trim().split(/\r?\n/)) {
    assert.ok(!line.includes('"'), 'quoted CSV rows require a dedicated parser and are unsupported here');
    const fields=line.split(',');
    assert.equal(fields.length, sourceSheet.table.dataSets.length + 1,
      'unexpected native source-table column layout');
    positions.forEach((position, group) => {
      const raw = fields[position + 1]?.trim();
      if(raw) groups[group].push(Number(raw));
    });
  }
  assert.equal(sourceSheet.table.format, 'column');
  assert.equal(sourceSheet.table.dataFormat, 'y_single');
  for(const id of inputIds){
    const dataset = await readJson(`data/sets/${id}.json`);
    assert.ok(Array.isArray(dataset.replicates) && dataset.replicates.length === 1,
      'only one replicate per source dataset is supported');
    for(const replicate of dataset.replicates){
      assert.ok(!(replicate.commonAttributes || []).some(flag => /EXCLUD|MISSING|CENSORED/i.test(flag)),
        'excluded or special-value source flags require explicit row filtering');
      assert.equal(replicate.cellAttributes?.length || 0, 0,
        'cell-level source selections/exclusions are not supported by this oracle');
    }
  }
  assert.ok(groups.every(group => group.length > 0 && group.every(Number.isFinite)));
  assert.equal(definition.isAllDataAnalyzed, true,
    'partial native analyses are not eligible for this oracle');
  assert.equal(parameters.content.experimentalDesign, 'MANN_WHITNEY_TEST');
  assert.equal(parameters.content.options.pValueTailType, 'P_VALUE_TWO_TAILED');
  assert.equal(parameters.content.options.swapDirection, false);
  return {groups, zip, parameters};
}

(async () => {
  const explicitSpecimens = process.argv.slice(2).map(file => ({ file, explicit: true }));
  const specimens = explicitSpecimens.slice();
  if(!specimens.length){
    specimens.push(
      {file:path.join(__dirname,'..','..','density-vs-upregulation-day5.prism')},
      {file:path.join(__dirname,'..','..','MW-Data1-DEFINITIVE-TEST-ONLY-resaved.prism')}
    );
  }
  let tested=0;
  let oracleCandidates=0;
  for (const sample of specimens) {
    const file = sample.file;
    if(!fs.existsSync(file)) {
      console.warn(`SKIP optional native corpus: ${path.basename(file)}`);
      continue;
    }
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const analysisIds = document.sheets?.analyses || [];
    for(const analysisId of analysisIds){
      const sheetPath = `analyses/${analysisId}/sheet.json`;
      const parameterPath = `analyses/${analysisId}/parameters.json`;
      if(!zip.file(sheetPath) || !zip.file(parameterPath)) continue;
      const sheet = JSON.parse(await zip.file(sheetPath).async('string'));
      const params = JSON.parse(await zip.file(parameterPath).async('string'));
      if(sheet.analysisClass !== 'T_TESTS_AND_NONPARAMETRIC'
        || params.content?.experimentalDesign !== 'MANN_WHITNEY_TEST'
        || params.content?.options?.swapDirection !== false) continue;
      oracleCandidates++;
      if(sheet.isAllDataAnalyzed !== true){
        if(sample.explicit) throw new Error(`${path.basename(file)}: selected Mann–Whitney analysis is partial`);
        continue;
      }
      const {groups, parameters} = await loadDataPair(file, analysisId);
      const exact=mannWhitney(groups[0],groups[1],{resamplingMode:'exact',alternative:'two-sided'});
      assert.equal(exact.method,'exact');
      const oraclePath = `analyses/${analysisId}/results.json`;
      assert.ok(zip.file(oraclePath), `${path.basename(file)}: no native results oracle for ${analysisId}`);
      const result = JSON.parse(await zip.file(oraclePath).async('string'));
      const nativeExact = result.content?.mannWhitneyTestModel?.mannWhitneyTest?.pValueExact?.value;
      const nativeU = result.content?.mannWhitneyTestModel?.mannWhitneyTest?.U;
      assert.ok(Number.isFinite(nativeExact), `${path.basename(file)}: finite native exact p-value is required`);
      assert.ok(Number.isFinite(nativeU), `${path.basename(file)}: finite native U is required`);
      near(exact.p,nativeExact,2e-11);
      assert.equal(exact.U,nativeU);
      assert.equal(parameters.content.options.pValueTailType,'P_VALUE_TWO_TAILED');
      tested++;
      const auto=mannWhitney(groups[0],groups[1],{resamplingMode:'auto'});
      if(groups[0].length + groups[1].length > 200 || groups[0].length * groups[1].length > 10000){
        assert.equal(auto.method,'asymptotic');
      }else if(new Set([...groups[0],...groups[1]]).size === groups[0].length + groups[1].length){
        assert.equal(auto.method,'asymptotic','normal Graphitix auto policy remains unchanged');
        assert.notEqual(auto.p,exact.p,'native exact p cannot be silently replaced with approximation');
      }
    }
  }
  if(explicitSpecimens.length && (tested === 0 || oracleCandidates === 0)){
    throw new Error('Explicit specimen had no supported native Mann–Whitney numerical oracle');
  }
  console.log(`PASS shared exact Mann–Whitney DP, orientation/tails/defaults and ${tested} native Prism specimens`);
})().catch(error=>{ console.error(error.stack); process.exitCode=1; });
