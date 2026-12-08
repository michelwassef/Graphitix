'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Blob } = require('node:buffer');

const nativePath = process.argv[2];
const requestedAnalysisId = process.argv[3] === '--receipt' ? '' : (process.argv[3] || '');
const receiptIndex = process.argv.indexOf('--receipt');
const receiptPath = receiptIndex >= 0 ? process.argv[receiptIndex + 1] || '' : '';
assert.ok(nativePath && fs.existsSync(nativePath), 'First argument: a .prism file');

global.window = global;
global.self = global;
global.Shared = {};
global.Components = {};
global.Main = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.jStat = require('../libs/jstat.min.js');
global.Blob = Blob;
global.alert = () => {};
global.requestAnimationFrame = callback => callback();
global.cancelAnimationFrame = () => {};
global.document = {
  body: {},
  createElement: () => ({}),
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {}
};
if(!global.navigator) global.navigator = {};
global.FileReader = class {
  readAsArrayBuffer(file) {
    file.arrayBuffer().then(
      result => this.onload({ target: { result } }),
      error => this.onerror(error)
    );
  }
};
console.debug = () => {};

require('../js/shared/prismBinary.js');
require('../js/shared/tableImport.js');
const analyses = require('../js/shared/prismAnalyses.js');
const { compareNativeResultFields } = require('./lib/prism-result-oracle.cjs');
require('../js/components/survival.js');

function parseNumericCsv(csv) {
  if(typeof csv !== 'string' || !csv.trim()) return [];
  return csv.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => line.split(',').map(value => {
    const text = String(value || '').trim();
    if(!text || text.toLowerCase() === 'undefined' || text.toLowerCase() === 'nan') return NaN;
    const numeric = Number(text);
    return Number.isFinite(numeric) ? numeric : NaN;
  }));
}

function resultViewByTitle(bridge, title) {
  return bridge.resultViews.find(view => String(view?.sheet?.title || '').endsWith(`:${title}`)) || null;
}

function maxDelta(rows) {
  const deltas = rows.flatMap(row => row.map(value => Number.isFinite(value.delta) ? Math.abs(value.delta) : 0));
  return deltas.length ? Math.max(...deltas) : 0;
}

function assertClose(actual, expected, label, tolerance = 1e-9) {
  assert.ok(Number.isFinite(actual), `${label} is not finite`);
  assert.ok(Number.isFinite(expected), `${label} expected value is not finite`);
  assert.ok(Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} differs from ${expected}`);
}

function postEventSurvival(km) {
  const values = new Map();
  for(const point of km?.steps || []) {
    values.set(Number(point.time), Number(point.survival));
  }
  return values;
}

function atRiskBefore(records, time) {
  return records.filter(record => Number(record.entry || 0) <= time && Number(record.time) >= time).length;
}

async function main() {
  const nativeBytes = fs.readFileSync(nativePath);
  const zip = await global.JSZip.loadAsync(nativeBytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const sourceSheets = new Map();
  for(const name of Object.keys(zip.files)) {
    if(!name.startsWith('data/sheets/') || !name.endsWith('/sheet.json')) continue;
    sourceSheets.set(name.split('/')[2], JSON.parse(await zip.file(name).async('string')));
  }
  const readJson = async name => zip.file(name)
    ? JSON.parse(await zip.file(name).async('string')) : null;
  const readText = async name => zip.file(name)
    ? zip.file(name).async('string') : null;
  const definitions = await analyses.discover({ document, sourceSheets, readJson, readText });
  const candidates = definitions.filter(definition => definition.analysisClass === 'SURVIVAL'
    && definition.settings?.test === 'survival');
  const definition = requestedAnalysisId
    ? candidates.find(item => item.id === requestedAnalysisId)
    : candidates[0];
  assert.ok(definition, 'No stored-result Survival definition found');
  assert.equal(definition.settings?.eventCode, 1);
  assert.equal(definition.settings?.censorCode, 0);
  assert.equal(definition.settings?.probabilityAs, 'PERCENTAGE');
  assert.equal(definition.settings?.errorBars, 'NONE');

  const errors = [];
  let importedRows = null;
  const input = {
    files: [Object.assign(new Blob([fs.readFileSync(nativePath)]), {
      name: path.basename(nativePath)
    })],
    dataset: {}
  };
  const imported = await global.Shared.tableImport.openFile(input, {
    prismTableId: definition.sourceSheetIds[0],
    suppressPrismBatch: true,
    onRows: rows => {
      importedRows = rows;
      return { rows: rows.length, cols: rows[0]?.length || 0 };
    },
    onError: (error, message) => errors.push(error?.message || message)
  });
  assert.deepEqual(errors, []);
  assert.ok(imported && Array.isArray(importedRows));

  const groups = new Map();
  importedRows.forEach(row => {
    const name = String(row?.[0] || '').trim();
    const time = Number(row?.[1]);
    const event = Number(row?.[2]);
    if(!name || !Number.isFinite(time) || (event !== 0 && event !== 1)) return;
    if(!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ time, event: event === 1, entry: 0 });
  });
  const series = Array.from(groups, ([name, records]) => ({ name, records }));
  assert.equal(series.length, 2, 'Expected two Survival groups');
  assert.deepEqual(series.map(group => group.name), ['Control', 'Treated']);

  const hooks = global.Components.survival.__testHooks;
  const km = series.map(group => hooks.computeKaplanMeier(group.records));
  const summary = {
    logRank: hooks.computeLogRank(series),
    logRankWilcoxon: hooks.computeGehanBreslowWilcoxon(series),
    series: series.map((group, index) => ({ ...group, km: km[index] }))
  };
  // Oracle values are loaded ONLY here, by this standalone certification
  // script. They never enter Prism discovery or Graphitix's analysis state.
  const oracle = await readJson(`analyses/${definition.id}/results.json`);
  assert.ok(oracle?.content, 'Expected offline Prism result reference');
  assert.ok(!Object.hasOwn(definition.nativeDescriptor, 'results'));
  const viewCsvs = await Promise.all((definition.nativeDescriptor.resultViews || []).map(async view => {
    const tableId = view.sheet?.table?.uid;
    return tableId ? readText(`data/tables/${tableId}/data.csv`) : null;
  }));
  const resultRows = Math.max(0, ...viewCsvs.filter(Boolean).map(csv => csv.trim().split(/\r?\n/).length));
  assert.ok(analyses.createNativeAnalysisBridge(definition));
  const comparison = compareNativeResultFields(
    { results: oracle },
    { summary },
    [
      ['logrankMantelCoxTest', 'logRank'],
      ['gehanBreslowWilcoxonTest', 'logRankWilcoxon']
    ].flatMap(([sourceTest, targetTest]) => [
      { nativePath: `results.content.curveComparison.${sourceTest}.chiSquared`, graphitixPath: `summary.${targetTest}.chi2`, kind: 'numeric', absoluteTolerance: 1e-9 },
      { nativePath: `results.content.curveComparison.${sourceTest}.df`, graphitixPath: `summary.${targetTest}.df`, kind: 'exact' },
      { nativePath: `results.content.curveComparison.${sourceTest}.pValue.value`, graphitixPath: `summary.${targetTest}.p`, kind: 'numeric', absoluteTolerance: 1e-12 }
    ])
  );
  assert.equal(comparison.status, 'numerically-matched');

  const proportionView = resultViewByTitle(definition.nativeDescriptor, 'Survival proportions');
  const proportionRows = parseNumericCsv(await readText(`data/tables/${proportionView?.sheet?.table?.uid}/data.csv`));
  const riskView = resultViewByTitle(definition.nativeDescriptor, '# at risk');
  const riskRows = parseNumericCsv(await readText(`data/tables/${riskView?.sheet?.table?.uid}/data.csv`));
  assert.ok(proportionRows.length && riskRows.length, 'Native Survival curve tables are missing');
  const proportionDeltas = [];
  const riskDeltas = [];
  series.forEach((group, index) => {
    const values = postEventSurvival(km[index]);
    proportionRows.forEach(row => {
      const time = row[0];
      const nativeValue = row[index + 1];
      if(!Number.isFinite(time) || !Number.isFinite(nativeValue)) return;
      const graphitixValue = values.get(time);
      assertClose(graphitixValue * 100, nativeValue, `${group.name} survival at ${time}`, 1e-9);
      proportionDeltas.push({ delta: graphitixValue * 100 - nativeValue });
    });
    riskRows.forEach(row => {
      const time = row[0];
      const nativeValue = row[index + 1];
      if(!Number.isFinite(time) || !Number.isFinite(nativeValue)) return;
      const graphitixValue = atRiskBefore(group.records, time);
      assert.equal(graphitixValue, nativeValue, `${group.name} risk set at ${time}`);
      riskDeltas.push({ delta: graphitixValue - nativeValue });
    });
  });

  const nativeSummary = oracle.content.dataSummary || {};
  const nativeSummaryRows = Object.values(nativeSummary).map(item => item?.value || {});
  const nativeEventCounts = nativeSummaryRows.map(item => Number(item.eventCount));
  const nativeCensorCounts = nativeSummaryRows.map(item => Number(item.censoredCount));
  assert.deepEqual(nativeEventCounts, series.map(group => group.records.filter(record => record.event).length));
  assert.deepEqual(nativeCensorCounts, series.map(group => group.records.filter(record => !record.event).length));
  assert.deepEqual(km.map(item => item.median), [null, 75]);

  const nativeResultRows = resultRows;
  const combinedFields = [
    ...comparison.fields,
    ...proportionDeltas,
    ...riskDeltas
  ];
  const combinedMaxDelta = Math.max(maxDelta([comparison.fields]), maxDelta([proportionDeltas]), maxDelta([riskDeltas]));
  const receipt = {
    schemaVersion: 1,
    runner: 'scripts/test-prism-analysis-survival.cjs',
    sourceFile: path.resolve(nativePath),
    sourceHash: crypto.createHash('sha256').update(nativeBytes).digest('hex'),
    transport: path.extname(nativePath).slice(1).toLowerCase(),
    nativeAnalysisId: definition.id,
    analysisClass: definition.analysisClass,
    graphitixEngine: 'survival',
    status: 'numerically-matched',
    sourceRows: importedRows.length,
    nativeResultRows,
    fieldCount: combinedFields.length,
    maxDelta: combinedMaxDelta,
    fields: combinedFields
  };
  if(receiptPath){
    fs.mkdirSync(path.dirname(path.resolve(receiptPath)), { recursive: true });
    fs.writeFileSync(path.resolve(receiptPath), `${JSON.stringify(receipt, null, 2)}\n`);
  }
  console.log(`PASS Survival ${definition.id}: ${importedRows.length} source rows, ${nativeResultRows} native result rows, ${comparison.fields.length} comparison fields, max delta ${combinedMaxDelta}`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
