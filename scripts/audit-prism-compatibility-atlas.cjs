'use strict';

// Read-only production-import audit of accepted atlas projects. No native
// saved statistic is installed into a running Graphitix session.
const fs = require('node:fs/promises');
const path = require('node:path');
const Zip = require('../libs/jszip.min.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const { inventory } = require('./audit-prism-analysis-definitions.cjs');

async function audit(root) {
  const files = [];
  for (const entry of await fs.readdir(path.join(root, 'seeds'), { withFileTypes: true })) {
    if (entry.isDirectory()) files.push({ id: entry.name, file: path.join(root, 'seeds', entry.name, 'baseline.prism') });
  }
  for (const entry of await fs.readdir(path.join(root, 'variants'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = path.join(root, 'variants', entry.name);
    const receiptFile = path.join(directory, 'receipt.json');
    const raw = await fs.readFile(receiptFile, 'utf8').catch(() => null);
    if (!raw) continue;
    const receipt = JSON.parse(raw);
    if (receipt.status !== 'native-rejected') files.push({ id: entry.name, file: path.join(directory, 'project.prism') });
  }
  const records = [];
  for (const item of files) {
    try {
      const imported = await inspectFile(item.file);
      const archive = await Zip.loadAsync(await fs.readFile(item.file));
      const document = JSON.parse(await archive.file('document.json').async('string'));
      const nativeAnalyses = document.sheets?.analyses === undefined
        ? { analyses: [] } : await inventory(item.file);
      const views = imported.result?.prismImportViews || [];
      records.push({ id: item.id, file: path.relative(root, item.file),
        errors: imported.errors,
        graphs: views.map(view => ({ graphId: view.graphId, name: view.name || view.title,
          represented: true, importable: view.prismMeta?.supported === true,
          component: view.prismMeta?.component, graphType: view.prismMeta?.graphType,
          reason: view.prismMeta?.reason || view.prismMeta?.unsupportedReason || null,
          sourceOwners: view.sourceTableOwners })),
        analyses: nativeAnalyses.analyses.map(analysis => ({ id: analysis.nativeUid,
          class: analysis.class, schema: analysis.schema, design: analysis.design,
          mapped: analysis.settingsMappingVerified, engine: analysis.engine,
          status: analysis.status, reason: analysis.reason })) });
    } catch (error) {
      records.push({ id: item.id, file: path.relative(root, item.file),
        errors: [{ code: error.code || 'audit-error', message: error.message }], graphs: [], analyses: [] });
    }
    if (records.length % 25 === 0) process.stdout.write(`Audited ${records.length}/${files.length}\n`);
  }
  const counts = new Map();
  for (const record of records) for (const analysis of record.analyses) {
    const key = JSON.stringify([analysis.class, analysis.design, analysis.status, analysis.reason]);
    const row = counts.get(key) || { class: analysis.class, design: analysis.design,
      mapped: analysis.mapped, status: analysis.status, reason: analysis.reason, projects: [] };
    row.projects.push(record.file);
    counts.set(key, row);
  }
  const report = { scope: 'Static production import and parameter mapping only; no rendered, computed or native-save compatibility certificate.',
    projects: records.length, importErrors: records.filter(r => r.errors.length).length,
    representedGraphs: records.reduce((n, r) => n + r.graphs.length, 0),
    importableGraphDescriptors: records.reduce((n, r) => n + r.graphs.filter(g => g.importable).length, 0),
    analysisDefinitions: records.reduce((n, r) => n + r.analyses.length, 0),
    mappedAnalysisDefinitions: records.reduce((n, r) => n + r.analyses.filter(a => a.mapped).length, 0),
    analysisCoverage: [...counts.values()], records };
  await fs.writeFile(path.join(root, 'graphitix-gap-audit.json'), JSON.stringify(report, null, 2) + '\n');
  const csv = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const rows = [['class', 'design', 'parameter_mapping', 'status', 'reason', 'projects'],
    ...report.analysisCoverage.map(row => [row.class, row.design, row.mapped, row.status, row.reason, row.projects.join(' | ')])];
  await fs.writeFile(path.join(root, 'graphitix-analysis-gaps.csv'), rows.map(row => row.map(csv).join(',')).join('\n') + '\n');
  process.stdout.write(JSON.stringify({ projects: report.projects, importErrors: report.importErrors,
    graphDescriptors: report.representedGraphs, importable: report.importableGraphDescriptors,
    analyses: report.analysisDefinitions, mapped: report.mappedAnalysisDefinitions }) + '\n');
}



// Acceptance scorecards intentionally do not infer live execution from this
// static inspector. They can be enriched only with hash-matched browser receipts.
const G0_SEEDS = Object.freeze([
  'user-example-prism-file-rich', 'user-confidence-bands', 'user-drug-response',
  'user-e-distances-copie', 'user-figure-pnas', 'user-testnew2',
  'user-orc6-roc-analysis', 'user-survival-baseline-20261026',
  'user-multiple-graph-types-merged', 'portfolio-grid-lines'
]);
const EVIDENCE_STAGES = Object.freeze(['E1', 'E2', 'E3', 'E4', 'E5']);
const EVIDENCE_STATUS = new Set(['PASS', 'FAIL', 'BLOCKED_BY_PROFILE', 'NOT_TESTED', 'INTENTIONALLY_OPAQUE']);

async function verifyNativeG1(root, output) {
  const os = require('node:os');
  const crypto = require('node:crypto');
  const { execFileSync } = require('node:child_process');
  const fixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), 'graphitix-prism-g1-'));
  const sourceFor = name => path.join(root, 'seeds', `user-${name}`, 'baseline.prism');
  const fixtures = ['confidence-bands', 'drug-response', 'multiple-graph-types-merged'];
  const receipts = [];
  try {
    for (const name of fixtures) {
      const directory = path.join(fixtureDir, name);
      await fs.mkdir(directory);
      // Copy, rather than symlink: works in standard Windows PowerShell without
      // developer-mode symlink privileges; source bytes remain unchanged.
      await fs.copyFile(sourceFor(name), path.join(directory, `${name}.prism`));
    }
    const checks = [
      ['confidence-bands', 'node', 'scripts/test-prism-atlas-one-phase-decay.cjs'],
      ['confidence-bands', 'python', 'scripts/test-prism-atlas-one-phase-decay-browser.py'],
      ['drug-response', 'node', 'scripts/test-prism-atlas-4pl-profile.cjs'],
      ['drug-response', 'python', 'scripts/test-prism-atlas-4pl-profile-browser.py']
    ];
    for (const [seed, runtime, script] of checks) {
      const log = path.join(path.dirname(output), `${seed}-${path.basename(script)}.log`);
      try {
        const text = execFileSync(runtime, [script, fixtureDir], {
          cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 180000,
          maxBuffer: 6 * 1024 * 1024, env: { ...process.env, PYTHONUNBUFFERED: '1' }
        });
        await fs.writeFile(log, text);
        receipts.push({ seed: `user-${seed}`, script,
          scriptSha256: crypto.createHash('sha256').update(await fs.readFile(path.resolve(__dirname, '..', script))).digest('hex'),
          outputSha256: crypto.createHash('sha256').update(text).digest('hex'),
          status: 'PASS', log: path.basename(log) });
      } catch (error) {
        await fs.writeFile(log, `${error.stdout || ''}\n${error.stderr || ''}\n${error.message}\n`);
        receipts.push({ seed: `user-${seed}`, script, status: 'FAIL', log: path.basename(log) });
      }
    }
    const evidence = [];
    for (const seed of ['confidence-bands', 'drug-response']) {
      const projectSeed = `user-${seed}`;
      const tests = receipts.filter(item => item.seed === projectSeed);
      if (tests.length !== 2 || tests.some(test => test.status !== 'PASS')) continue;
      const bytes = await fs.readFile(sourceFor(seed));
      const archive = await Zip.loadAsync(bytes);
      const document = JSON.parse(await archive.file('document.json').async('string'));
      // Only the verified source-bound graph is certified, never every graph
      // belonging to the same native project.
      const id = seed === 'confidence-bands'
        ? document.sheets.graphs[0] : document.sheets.graphs[1];
      evidence.push({ seed: projectSeed, graphId: id,
        sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
        E2: 'PASS', ...(seed === 'drug-response' ? { E4: 'PASS' } : {}), evidence: {
          kind: 'authentic-prism-source-numerical-and-chromium-owner-reopen',
          tests: tests.map(item => ({ script: item.script, scriptSha256: item.scriptSha256,
            outputSha256: item.outputSha256, log: item.log })),
          visualPixelParity: false, nativePrismWriteback: false,
          lifecycleScope: seed === 'drug-response'
            ? 'source-edit-recompute, sibling Scatter owner isolation and .graph reopen'
            : 'source-edit-recompute and .graph reopen; sibling same-component isolation not tested' 
        } });
    }
    return { records: evidence, checks: receipts };
  } finally {
    await fs.rm(fixtureDir, { recursive: true, force: true });
  }
}

async function benchmarkG0(root, options = {}) {
  const crypto = require('node:crypto');
  const output = path.resolve(options.output || path.join(root, 'graphitix-g0-acceptance.json'));
  if (options.browserReceipt && options.verifyG1) {
    throw Error('Choose either --browser-receipt or --verify-g1, not both');
  }
  let browser = { records: [] };
  if (options.browserReceipt) browser = JSON.parse(await fs.readFile(options.browserReceipt, 'utf8'));
  if (options.verifyG1) browser = await verifyNativeG1(root, output);
  if (!Array.isArray(browser.records)) throw Error('G0 browser receipt must contain a records array');
  // The receipt alone is not an authority: verify test-code and captured
  // output bytes as well as the original native project fingerprint.
  const evidenceDirectory = path.dirname(options.browserReceipt || output);
  for (const item of browser.records) {
    const checks = item.evidence?.checks || item.evidence?.tests || [];
    if ((item.E2 === 'PASS' || item.E2 === 'FAIL' || item.E4 === 'PASS') && !checks.length) {
      throw Error(`Missing test provenance for ${item.seed}/${item.graphId}`);
    }
    for (const check of checks) {
      const scriptRel = String(check.script || '');
      const logName = String(check.outputLog || check.log || '');
      if (!/^scripts\/[a-zA-Z0-9_.-]+$/.test(scriptRel) && !/^[a-zA-Z0-9_.-]+$/.test(scriptRel)) {
        throw Error(`Invalid receipt test path: ${scriptRel}`);
      }
      if (!/^[a-zA-Z0-9_.-]+$/.test(logName)) {
        throw Error(`Invalid receipt log path: ${logName}`);
      }
      const scriptFile = path.resolve(__dirname, '..', scriptRel.startsWith('scripts/')
        ? scriptRel : `scripts/${scriptRel}`);
      const scriptBytes = await fs.readFile(scriptFile);
      const logBytes = await fs.readFile(path.join(evidenceDirectory, logName));
      const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
      if (sha256(scriptBytes) !== check.scriptSha256
          || sha256(logBytes) !== check.outputSha256) {
        throw Error(`Stale code or output receipt for ${item.seed}/${item.graphId}`);
      }
    }
  }
  const receiptKeys = browser.records.map(item => `${item.seed}:${item.graphId}`);
  if (new Set(receiptKeys).size !== receiptKeys.length) {
    throw Error('Duplicate browser receipt for the same project/graph UUID');
  }
  const actual = [];
  const unused = new Set(browser.records.map(item => `${item.seed}:${item.graphId}`));
  for (const seed of G0_SEEDS) {
    const file = path.join(root, 'seeds', seed, 'baseline.prism');
    const bytes = await fs.readFile(file);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    const zip = await Zip.loadAsync(bytes, { checkCRC32: true });
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const graphIds = document.sheets?.graphs || [];
    const analyses = document.sheets?.analyses || [];
    let result = null;
    let errors = [];
    try {
      const imported = await inspectFile(file);
      result = imported.result;
      errors = imported.errors || [];
    } catch (error) {
      errors = [{ code: error.code || 'import-error', message: error.message }];
    }
    const views = result?.prismImportViews || [];
    const graphs = [];
    for (const graphId of graphIds) {
      const view = views.find(item => String(item.graphId) === String(graphId));
      const stage = {
        E1: errors.length ? 'FAIL' : view?.prismMeta?.supported === true ? 'PASS'
          : view ? 'BLOCKED_BY_PROFILE' : 'FAIL',
        E2: 'NOT_TESTED', E3: 'NOT_TESTED', E4: 'NOT_TESTED', E5: 'NOT_TESTED'
      };
      const receipt = browser.records.find(item => item.seed === seed && item.graphId === graphId);
      if (receipt) {
        if (receipt.sha256 !== hash) throw Error(`Stale browser receipt for ${seed}/${graphId}`);
        if (receipt.E2 && !EVIDENCE_STATUS.has(receipt.E2)) throw Error(`Invalid E2 status for ${seed}`);
        if (receipt.E2) {
          if (receipt.E2 === 'PASS' && stage.E1 !== 'PASS') {
            throw Error(`Browser receipt contradicts structural import for ${seed}/${graphId}`);
          }
          stage.E2 = receipt.E2;
        }
        if (receipt.E4) {
          if (!EVIDENCE_STATUS.has(receipt.E4)) throw Error(`Invalid E4 status for ${seed}`);
          if (receipt.E4 === 'PASS' && stage.E2 !== 'PASS') {
            throw Error(`Reopen receipt requires a passed owner/render gate for ${seed}/${graphId}`);
          }
          stage.E4 = receipt.E4;
        }
        unused.delete(`${seed}:${graphId}`);
      }
      const sheetFile = zip.file(`graphs/${graphId}/sheet.json`);
      const nativeSheet = sheetFile ? JSON.parse(await sheetFile.async('string')) : {};
      graphs.push({ graphId, title: nativeSheet.title || view?.title || graphId,
        component: view?.prismMeta?.component || null,
        nativeSourceTableIds: view?.sourceTableOwners || [],
        unsupportedReason: view?.prismMeta?.unsupportedReason || view?.prismMeta?.reason || null,
        stages: stage, browserEvidence: receipt?.evidence || null });
    }
    actual.push({ seed, relativeFile: `seeds/${seed}/baseline.prism`, sha256: hash,
      nativeGraphs: graphIds.length, nativeAnalyses: analyses.length,
      importErrors: errors, graphs });
  }
  if (unused.size) throw Error(`Browser receipt contains unrecognized graph IDs: ${[...unused].join(', ')}`);
  const report = {
    schema: 'graphitix-prism-g0-v1',
    scope: 'G0 real-seed project acceptance; E1 is structural inspection; E2 requires a hash-verified mounted-browser receipt. E3–E5 are NOT inferred.',
    stageMeaning: { E1: 'native graph recognized and structurally representable',
      E2: 'correct browser owner, source identity and live graph rendered',
      E3: 'independent Prism numerical AND visual parity',
      E4: 'source edit, recalculation, same-component isolation and canonical .graph reopen',
      E5: 'native Prism opened/saved/reopened the modified project' },
    projects: actual
  };
  await fs.mkdir(path.dirname(output), { recursive: true });
  if (browser.checks) report.verificationChecks = browser.checks;
  await fs.writeFile(output, JSON.stringify(report, null, 2) + '\n');
  const csv = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const rows = [['seed', 'sha256', 'graphUid', 'nativeTitle', 'component', ...EVIDENCE_STAGES, 'reason'],
    ...actual.flatMap(project => project.graphs.map(graph =>
      [project.seed, project.sha256, graph.graphId, graph.title, graph.component,
        ...EVIDENCE_STAGES.map(stage => graph.stages[stage]), graph.unsupportedReason]))];
  const csvFile = output.replace(/\.json$/i, '.csv');
  await fs.writeFile(csvFile, rows.map(row => row.map(csv).join(',')).join('\n') + '\n');
  const summary = { projects: actual.length, graphs: actual.reduce((total, p) => total + p.graphs.length, 0),
    failures: actual.flatMap(p => p.graphs.filter(g => g.stages.E1 === 'FAIL').map(g => p.seed)),
    stages: Object.fromEntries(EVIDENCE_STAGES.map(stage =>
      [stage, Object.fromEntries([...EVIDENCE_STATUS].map(status => [status,
        actual.flatMap(p => p.graphs).filter(graph => graph.stages[stage] === status).length]))])) };
  process.stdout.write(JSON.stringify({ output, csv: csvFile, summary }) + '\n');
  return report;
}


if (require.main === module) {
  const argv = process.argv.slice(2);
  const root = path.resolve(argv[argv.includes('--g0') ? argv.indexOf('--g0') + 1 : 0] || '.');
  const opt = name => { const index = argv.indexOf(name); return index >= 0 ? argv[index + 1] : undefined; };
  (argv.includes('--g0')
    ? benchmarkG0(root, { output: opt('--output'), browserReceipt: opt('--browser-receipt'), verifyG1: argv.includes('--verify-g1') })
    : audit(root)).catch(error => {
      process.stderr.write(error.message + '\n'); process.exitCode = 1;
    });
}
module.exports = { audit, benchmarkG0 };
