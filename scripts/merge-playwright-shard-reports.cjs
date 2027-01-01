'use strict';

const fs = require('fs');
const path = require('path');
const { assertReportSchema, validateCaseEvidence } = require('../test-support/testReportSchema.js');
const { buildTestEnvironment, resolveVendorMode } = require('../test-support/testReportEnvironment.js');
const { mergeCaseEvidence, normalizeFile } = require('../test-support/jestCaseEvidence.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const LANE = 'full-chromium';

function parseArgs(argv) {
  const options = { inputDir: null, output: null, shards: 4 };
  for (let index = 0; index < argv.length; index += 1) {
    const value = () => String(argv[++index] || '').trim();
    if (argv[index] === '--input-dir') options.inputDir = value();
    else if (argv[index] === '--output') options.output = value();
    else if (argv[index] === '--shards') options.shards = Number(value());
  }
  if (!options.inputDir || !options.output || !Number.isInteger(options.shards) || options.shards < 2) {
    throw new Error('Usage: node scripts/merge-playwright-shard-reports.cjs --input-dir <directory> --output <report.json> [--shards 4]');
  }
  return options;
}

function listJsonReports(directory) {
  if (!fs.existsSync(directory)) return [];
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory() && !entry.isSymbolicLink()) files.push(...listJsonReports(target));
    else if (entry.isFile() && /^full-chromium-shard-\d+\.json$/i.test(entry.name)) files.push(target);
  }
  return files.sort();
}

function readJson(file, label, failures) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    failures.push(`${label}: ${error.message}`);
    return null;
  }
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function caseEvidenceTestCount(evidenceParts) {
  return evidenceParts.reduce((total, part) => total + part.files.reduce(
    (fileTotal, file) => fileTotal + file.tests.length,
    0
  ), 0);
}

function environmentIdentity(environment) {
  if (!environment) return null;
  return {
    node: environment.node,
    platform: environment.platform,
    arch: environment.arch,
    ci: environment.ci,
    vendorMode: environment.vendorMode
  };
}

function fallbackManifestEvidence(checks) {
  return {
    status: 'unavailable',
    checks,
    schemaVersion: 1,
    lane: LANE,
    manifest: { total: 0 },
    coveredScenarioIds: [],
    omittedScenarioIds: [],
    skipDeclarations: { count: 0, entries: [] },
    files: {},
    patterns: {},
    discovery: {}
  };
}

function run(options) {
  const inputDir = path.resolve(ROOT_DIR, options.inputDir);
  const outputPath = path.resolve(ROOT_DIR, options.output);
  const manifestPath = outputPath.replace(/\.json$/i, '.manifest.json');
  const skipPath = outputPath.replace(/\.json$/i, '.skips.json');
  const casesPath = outputPath.replace(/\.json$/i, '.cases.json');
  const failures = [];
  const reportsByShard = new Map();
  const evidenceParts = [];
  const manifests = [];
  const skipLedgers = [];

  for (const reportPath of listJsonReports(inputDir)) {
    const report = readJson(reportPath, `Could not read ${reportPath}`, failures);
    const match = /full-chromium-shard-(\d+)\.json$/i.exec(reportPath);
    const index = match ? Number(match[1]) : null;
    if (!Number.isInteger(index) || index < 1 || index > options.shards) {
      failures.push(`Unexpected shard report path: ${reportPath}`);
      continue;
    }
    if (reportsByShard.has(index)) {
      failures.push(`Shard ${index}/${options.shards} has more than one report.`);
      continue;
    }
    if (!report) continue;
    try {
      assertReportSchema(report, `Chromium shard ${index}/${options.shards}`);
    } catch (error) {
      failures.push(error.message);
      continue;
    }
    if (report.lane !== LANE || report.playwrightShard?.index !== index
      || report.playwrightShard?.total !== options.shards) {
      failures.push(`Shard ${index}/${options.shards} has mismatched lane or shard metadata.`);
      continue;
    }
    reportsByShard.set(index, { report, reportPath });

    const sidecar = suffix => reportPath.replace(/\.json$/i, suffix);
    const caseEvidence = readJson(sidecar('.cases.json'), `Shard ${index} case evidence`, failures);
    if (caseEvidence) {
      const evidenceFailures = validateCaseEvidence(caseEvidence);
      if (evidenceFailures.length > 0) failures.push(...evidenceFailures.map(item => `Shard ${index}: ${item}`));
      if (caseEvidence.lane !== LANE || caseEvidence.framework !== 'playwright'
        || !sameJson(caseEvidence.summary, report.caseEvidence?.summary)) {
        failures.push(`Shard ${index} case evidence does not match its lane report.`);
      }
      evidenceParts.push(caseEvidence);
    }

    const manifest = readJson(sidecar('.manifest.json'), `Shard ${index} manifest`, failures);
    if (manifest) {
      if (manifest.schemaVersion !== 1 || manifest.lane !== LANE || !Array.isArray(manifest.entries)) {
        failures.push(`Shard ${index} has an invalid test manifest.`);
      } else {
        manifests.push({ index, manifest });
      }
    }
    const skipLedger = readJson(sidecar('.skips.json'), `Shard ${index} skip ledger`, failures);
    if (skipLedger) {
      if (skipLedger.schemaVersion !== 1 || skipLedger.lane !== LANE || !Array.isArray(skipLedger.entries)) {
        failures.push(`Shard ${index} has an invalid skip ledger.`);
      } else {
        skipLedgers.push({ index, skipLedger });
      }
    }
  }

  for (let index = 1; index <= options.shards; index += 1) {
    if (!reportsByShard.has(index)) failures.push(`Missing Chromium shard ${index}/${options.shards}.`);
  }

  const orderedReports = Array.from(reportsByShard.entries()).sort(([left], [right]) => left - right);
  const base = orderedReports[0]?.[1].report || null;
  const reportEnvironment = base?.environment || buildTestEnvironment(resolveVendorMode(LANE));
  const expectedFiles = new Set((manifests[0]?.manifest.entries || [])
    .filter(entry => entry.framework === 'playwright')
    .map(entry => `e2e/${normalizeFile(entry.file, ROOT_DIR).replace(/^e2e\//, '')}`));
  const observedFiles = new Map();
  for (const part of evidenceParts) {
    for (const file of part.files) {
      const key = normalizeFile(file.file, ROOT_DIR);
      if (observedFiles.has(key)) failures.push(`Test file appears in multiple Chromium shards: ${key}`);
      observedFiles.set(key, file);
      if (!expectedFiles.has(key)) failures.push(`Chromium shard reported a file outside the manifest: ${key}`);
    }
  }
  for (const file of expectedFiles) {
    if (!observedFiles.has(file)) failures.push(`No Chromium case evidence was collected for manifest file: ${file}`);
  }
  const expectedCaseCount = Number(base?.manifestEvidence?.discovery?.playwrightChromium?.tests);
  const observedCaseCount = caseEvidenceTestCount(evidenceParts);
  if (Number.isFinite(expectedCaseCount) && observedCaseCount !== expectedCaseCount) {
    failures.push(`Collected ${observedCaseCount} Chromium cases; inventory expected ${expectedCaseCount}.`);
  }
  if (manifests.length > 0) {
    const canonical = manifests[0].manifest;
    for (const { index, manifest } of manifests.slice(1)) {
      if (!sameJson(manifest.summary, canonical.summary) || !sameJson(manifest.entries, canonical.entries)) {
        failures.push(`Shard ${index} used a different test manifest.`);
      }
    }
  }
  if (skipLedgers.length > 0) {
    const canonical = skipLedgers[0].skipLedger.entries;
    for (const { index, skipLedger } of skipLedgers.slice(1)) {
      if (!sameJson(skipLedger.entries, canonical)) failures.push(`Shard ${index} used a different skip ledger.`);
    }
  }
  if (base) {
    if (base.manifestEvidence.status !== 'passed' || (base.manifestEvidence.checks || []).length > 0) {
      failures.push('The test inventory reported failed checks.');
    }
    for (const [index, { report }] of orderedReports) {
      if (!sameJson(environmentIdentity(report.environment), environmentIdentity(base.environment))) {
        failures.push(`Shard ${index} ran in a different environment.`);
      }
      if (!sameJson(report.manifestEvidence, base.manifestEvidence)) {
        failures.push(`Shard ${index} reported different manifest coverage.`);
      }
      if (report.initialStatus !== 0) failures.push(`Chromium shard ${index}/${options.shards} failed.`);
    }
  }

  const caseEvidence = mergeCaseEvidence({
    lane: LANE,
    environment: environmentIdentity(reportEnvironment),
    evidence: evidenceParts.length > 0 ? evidenceParts : [{ framework: 'playwright', files: [] }],
    expectedFrameworks: ['playwright']
  });
  failures.push(...validateCaseEvidence(caseEvidence).map(item => `Merged case evidence: ${item}`));
  if (caseEvidence.summary.failed > 0) failures.push(`Merged case evidence contains ${caseEvidence.summary.failed} failed tests.`);

  const manifest = manifests[0]?.manifest || {
    schemaVersion: 1,
    lane: LANE,
    summary: { total: 0 },
    entries: []
  };
  const skipEntries = skipLedgers[0]?.skipLedger.entries || [];
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, generatedAt: new Date().toISOString() }, null, 2)}\n`);
  fs.writeFileSync(skipPath, `${JSON.stringify({
    schemaVersion: 1,
    lane: LANE,
    generatedAt: new Date().toISOString(),
    entries: skipEntries
  }, null, 2)}\n`);
  fs.writeFileSync(casesPath, `${JSON.stringify(caseEvidence, null, 2)}\n`);

  const initial = orderedReports.flatMap(([index, { report }]) => report.initial.map(command => ({ ...command, shard: index })));
  const missing = Array.from({ length: options.shards }, (_, index) => index + 1)
    .filter(index => !reportsByShard.has(index));
  for (const index of missing) initial.push({
    label: `full-chromium-shard-${index}`,
    status: 1,
    error: 'Shard report was not uploaded.'
  });
  if (failures.length > 0) initial.push({
    label: 'merge-playwright-shards',
    status: 1,
    error: failures.join('; ')
  });

  const artifactPath = relative => path.relative(ROOT_DIR, relative).replace(/\\/g, '/');
  const reportPath = artifactPath(outputPath);
  const casePath = artifactPath(casesPath);
  const manifestArtifact = artifactPath(manifestPath);
  const skipArtifact = artifactPath(skipPath);
  const diagnosticRoot = 'artifacts/test-reports/playwright-diagnostics';
  const report = {
    schemaVersion: 1,
    lane: LANE,
    initialStatus: failures.length > 0 || orderedReports.some(([, item]) => item.report.initialStatus !== 0) ? 1 : 0,
    diagnosticStatus: null,
    durationMs: Math.max(0, ...orderedReports.map(([, item]) => Number(item.report.durationMs) || 0)),
    environment: {
      ...reportEnvironment,
      serverProvenance: orderedReports.flatMap(([, item]) => item.report.environment.serverProvenance || [])
    },
    oracle: { policy: 'not-applicable' },
    manifestEvidence: base?.manifestEvidence || fallbackManifestEvidence(failures),
    artifactPolicy: base?.artifactPolicy || {
      schemaVersion: 1,
      retentionDays: 14,
      required: ['laneReport', 'manifest', 'skipLedger', 'caseEvidence'],
      optional: ['playwright-report', 'test-results', 'artifacts/perf-summaries'],
      missingArtifactPolicy: { required: 'error', optional: 'ignore' }
    },
    caseEvidence: { artifact: casePath, summary: caseEvidence.summary, granularity: caseEvidence.granularity },
    artifacts: {
      playwright: [diagnosticRoot],
      performance: [diagnosticRoot],
      coverage: [],
      serverProvenance: [],
      manifest: [manifestArtifact],
      skipLedger: [skipArtifact],
      caseEvidence: [casePath],
      laneReport: reportPath
    },
    playwrightShards: {
      expected: options.shards,
      reported: orderedReports.length,
      missing,
      failed: orderedReports.filter(([, item]) => item.report.initialStatus !== 0).map(([index]) => index)
    },
    initial,
    diagnostic: []
  };
  assertReportSchema(report, 'Merged full Chromium lane report');
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  return report.initialStatus;
}

if (require.main === module) {
  try {
    process.exitCode = run(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
