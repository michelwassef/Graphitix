'use strict';

// SG04 projection-shadow census. Reads original repository fixtures through
// the production importer and emits only paths, statuses and semantic-field
// diagnostics—never source observations or native archive payloads.
const fs = require('node:fs/promises');
const path = require('node:path');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const FIXTURES = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary', 'v10');
const DEFAULT_OUTPUT = path.join(__dirname, '..', 'refactors-todo',
  'Graphitix_Prism_Refactor_Handoff', 'research', 'SG04_XY_SHADOW_ATLAS_2026-11-11.json');

async function collect(directory){
  const output = [];
  for(const entry of (await fs.readdir(directory, { withFileTypes: true }))
    .sort((a,b) => a.name.localeCompare(b.name))){
    const full = path.join(directory, entry.name);
    if(entry.isDirectory()) output.push(...await collect(full));
    else if(entry.isFile() && entry.name.toLowerCase().endsWith('.prism')) output.push(full);
  }
  return output;
}
const sum = (object, key) => { object[key] = (object[key] || 0) + 1; };

async function audit(directory = FIXTURES){
  const files = await collect(directory);
  const entries = [];
  const statuses = {};
  const components = {};
  const divergentFields = {};
  const missingFields = {};
  const totals = { examined: 0, equal: 0, divergent: 0, missing: 0, unverified: 0, outOfScope: 0, unresolvedPlotOccurrences: 0,
    applied: 0, rendered: 0, writable: 0 };
  for(const file of files){
    const relative = path.relative(directory, file).replaceAll(path.sep, '/');
    let result = null, errors = [];
    try { ({ result, errors } = await inspectFile(file)); }
    catch(error){ errors = [{ code: error?.code || null, message: 'inspection-threw' }]; }
    const shadow = result?.prismSemanticShadow;
    const status = shadow?.status || (errors.length ? 'import-error' : 'no-report');
    const component = result?.prismMeta?.component || 'unresolved';
    const record = { fixture: relative, component, status,
      graphUid: result?.prismGraphId || null,
      reason: shadow?.reason || (errors.length ? errors[0].message : null),
      coverage: shadow?.coverage || null,
      disagreements: (shadow?.comparisons || [])
        .filter(row => ['missing', 'divergent'].includes(row.status))
        .map(row => ({ role: row.role, property: row.property, legacyPath: row.legacyPath,
          status: row.status })) };
    entries.push(record);
    sum(statuses, status);
    sum(components, component);
    for(const [key, count] of Object.entries(shadow?.coverage || {})){
      if(Object.prototype.hasOwnProperty.call(totals, key)) totals[key] += count;
    }
    for(const disagreement of record.disagreements){
      if(disagreement.status === 'divergent') sum(divergentFields, disagreement.legacyPath);
      else sum(missingFields, disagreement.legacyPath);
    }
  }
  return { schemaVersion: 1, evidenceStage: 'E1-vs-legacy-projection-only',
    physicalFileCount: files.length, statuses, components, totals,
    divergentFields, missingFields, entries };
}

if(require.main === module){
  const outputIndex = process.argv.indexOf('--output');
  const output = outputIndex >= 0 ? path.resolve(process.argv[outputIndex + 1]) : DEFAULT_OUTPUT;
  const inputIndex = process.argv.indexOf('--input');
  audit(inputIndex >= 0 ? path.resolve(process.argv[inputIndex + 1]) : FIXTURES)
    .then(async result => {
      await fs.mkdir(path.dirname(output), { recursive: true });
      await fs.writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
      console.log(JSON.stringify({ fileCount: result.physicalFileCount,
        statuses: result.statuses, components: result.components,
        totals: result.totals, divergentFields: result.divergentFields,
        missingFields: result.missingFields, output }, null, 2));
    }).catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = Object.freeze({ audit });
