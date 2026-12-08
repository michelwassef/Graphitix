'use strict';
// Independent Prism numerical oracle for a native DESCRIPTIVE_STATISTICS
// analysis. The computed Graphitix state NEVER receives native results.json;
// the test-only comparator opens it only AFTER computing from source data.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const corpus=process.argv[2];
if(!corpus){console.error('Usage: node scripts/test-prism-atlas-statistics-oracle.cjs /extracted/atlas');process.exit(2);}
global.window=global;
global.Shared={};
global.jStat=require(path.join(root,'libs/jstat.min.js'));
global.JSZip=require(path.join(root,'libs/jszip.min.js'));
require(path.join(root,'js/shared/stats.js'));
require(path.join(root,'js/shared/boxStatsModel.js'));
const prismAnalyses=require(path.join(root,'js/shared/prismAnalyses.js'));
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const near=(actual,expected,name)=>{
  assert.equal(Number.isFinite(actual),true,`${name}: computed result missing`);
  assert.equal(Number.isFinite(expected),true,`${name}: independently saved Prism value missing`);
  const error=Math.abs(actual-expected);
  assert.ok(error<=1e-9*Math.max(1,Math.abs(expected)),
    `${name}: Graphitix ${actual} differs from Prism ${expected} (error ${error})`);
  return {field:name,computed:actual,prismSaved:expected,absError:error};
};
async function main(){
  const file=path.join(corpus,'shading','shading.prism');
  const bytes=await fs.readFile(file);
  const zip=await global.JSZip.loadAsync(bytes,{checkCRC32:true});
  const readJson=async name=>zip.file(name)?JSON.parse(await zip.file(name).async('string')):null;
  const document=await readJson('document.json');
  const sources=new Map();
  for(const filename of Object.keys(zip.files)){
    const match=/^data\/sheets\/([^/]+)\/sheet\.json$/.exec(filename);
    if(match)sources.set(match[1],await readJson(filename));
  }
  const definitions=await prismAnalyses.discover({document,sourceSheets:sources,readJson});
  const analysis=definitions.find(item=>item.analysisClass==='DESCRIPTIVE_STATISTICS');
  assert.ok(analysis,'Native descriptive analysis must be discovered');
  assert.equal(analysis.status,'unsupported','No unsupported native recipe may be auto-executed');
  assert.ok(!Object.hasOwn(analysis.nativeDescriptor,'results'));
  const parameters=analysis.nativeDescriptor.parameters;
  assert.equal(parameters.$id,'analyses/descriptive_statistics/parameters.schema.json');
  assert.equal(parameters.content.data.handleReplicatesAs,'AVERAGE');
  assert.equal(parameters.content.options.confidenceLevel,95);
  assert.equal(parameters.content.calc.mean,true);
  assert.equal(parameters.content.calc.meanCI,true);
  assert.equal(parameters.content.calc.median,true);
  const source=analysis.nativeDescriptor.sourceTable;
  assert.equal(source.format,'xy');
  const tableId=sources.get(source.sheetId).table.uid;
  const csv=await zip.file(`data/tables/${tableId}/data.csv`).async('string');
  const values=csv.trim().split(/\r?\n/).map(line=>Number(line.split(',')[2]));
  assert.ok(values.length>4&&values.every(Number.isFinite));
  // This IS Graphitix's production Box stats engine, not an independent test formula.
  const summary=global.Shared.boxStatsModel.computeTraceSummary(values,{quartileMethod:'prism'});
  const meanSE=summary.sd/Math.sqrt(summary.count);
  const critical=global.Shared.stats.studentTQuantile(.975,summary.count-1);
  assert.ok(Number.isFinite(critical));
  const computed={n:summary.count,sum:summary.sum,mean:summary.mean,sd:summary.sd,
    meanSE,median:summary.median,
    meanCILower:summary.mean-critical*meanSE,meanCIUpper:summary.mean+critical*meanSE};
  // No Prism cached result has been read above this line. It is an independent
  // test fixture, never passed to discover(), owner UI, stats engine or .graph.
  const oracle=await readJson(`analyses/${analysis.id}/results.json`);
  const valuesSaved=Object.values(oracle.content.samples)[0].value;
  const expected={n:valuesSaved.n,sum:valuesSaved.sum,mean:valuesSaved.mean,sd:valuesSaved.sd,
    meanSE:valuesSaved.meanSE,median:valuesSaved.median,
    meanCILower:valuesSaved.meanCI.lower,meanCIUpper:valuesSaved.meanCI.upper};
  const checked=Object.keys(computed).map(key=>near(computed[key],expected[key],key));
  console.log(`PASS atlas independent DESCRIPTIVE_STATISTICS: ${checked.length} source-computed fields match Prism saved numerical oracle; ${values.length} samples; no result import`);
  console.log(JSON.stringify({sourceHash:sha(bytes),analysisUid:analysis.id,
    engine:'Shared.boxStatsModel.computeTraceSummary + Shared.stats.studentTQuantile',
    translationStatus:'unsupported-in-live-import',oracleRole:'test-only',
    numericalFieldsMatched:checked.length,maxAbsError:Math.max(...checked.map(item=>item.absError)),
    numericE3:'oracle-matched',runtimeParameterBridge:'NOT_IMPLEMENTED'}));
}
main().catch(error=>{console.error(error.stack||error);process.exitCode=1});
