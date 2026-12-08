#!/usr/bin/env node
'use strict';

// Atlas-wide pass-1 import audit. This reads *native parameter descriptors*
// already extracted by the existing Prism reader. It never reads Prism's
// stored results, changes a project, or authorizes a statistical calculation.
const fs = require('node:fs');
const path = require('node:path');
const PrismAnalyses = require('../js/shared/prismAnalyses.js');

function main(args){
  const atlasArg = args.indexOf('--atlas');
  const outArg = args.indexOf('--out');
  if(atlasArg < 0 || !args[atlasArg + 1]){
    throw new Error('Usage: node scripts/audit-prism-stat-parameters.cjs --atlas PATH [--out REPORT.json]');
  }
  const sourceDir = path.resolve(args[atlasArg + 1]);
  const decodingDir = path.basename(sourceDir) === 'decoding-production'
    ? sourceDir : path.join(sourceDir, 'decoding-production');
  const filenames = fs.readdirSync(decodingDir)
    .filter(name => /^variant_recipe-.*\.json$/.test(name)).sort();
  if(!filenames.length) throw new Error('No recipe variants found under decoding-production');

  const rows = [];
  for(const name of filenames){
    const variant = JSON.parse(fs.readFileSync(path.join(decodingDir, name), 'utf8'));
    for(const analysis of variant?.prism?.analysisDiscovery || []){
      if(!analysis?.nativeDescriptor?.parameters?.content) continue;
      const inspection = PrismAnalyses.inspectNativeStatParameters(analysis);
      rows.push({ fixture: name, ...inspection });
    }
  }
  const families = Object.create(null);
  for(const entry of rows){
    const key = `${entry.analysisClass} / ${entry.experimentalDesign || '(none)'}`;
    const group = families[key] ||= { fixtures: 0, candidateFixtures: 0, blockedFixtures: 0,
      fieldStates: Object.create(null), reviewPaths: Object.create(null) };
    group.fixtures++;
    if(entry.candidateSettings) group.candidateFixtures++;
    if(entry.blockers.length) group.blockedFixtures++;
    for(const field of entry.fields){
      group.fieldStates[field.state] = (group.fieldStates[field.state] || 0) + 1;
      if(field.state === 'review-required') group.reviewPaths[field.path] =
        (group.reviewPaths[field.path] || 0) + 1;
    }
  }
  const report = { version: 1, scope: 'variant_recipe-*.json',
    fixtureCount: filenames.length, analysisOccurrences: rows.length,
    method: 'native-parameter-pass1-no-results-imported-no-statistics-executed',
    families, analyses: rows };
  if(outArg >= 0){
    if(!args[outArg + 1]) throw new Error('--out requires a path');
    fs.writeFileSync(path.resolve(args[outArg + 1]), JSON.stringify(report, null, 2) + '\n');
  }
  const counts = Object.entries(families).map(([family, stat]) => ({
    family, fixtures: stat.fixtures, candidates: stat.candidateFixtures,
    reviewFields: stat.fieldStates['review-required'] || 0,
    blocked: stat.blockedFixtures
  }));
  process.stdout.write(JSON.stringify({ fixtures: filenames.length,
    analyses: rows.length, families: counts }, null, 2) + '\n');
  return report;
}

if(require.main === module){
  try { main(process.argv.slice(2)); }
  catch(error){ process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}
module.exports = { main };
