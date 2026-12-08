'use strict';
// Production importer admission census; does not certify mounted rendering.
// Usage: node scripts/audit-prism-import-admission.cjs ROOT OUTPUT PORT [WORKERS]
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const { installLocalCdnOverrides } = require('../e2e/helpers/vendorOverrides');

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function inventory(root, concurrency) {
  const files = [], walkErrors = [], readErrors = [];
  async function walk(directory) {
    try {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const filename = path.join(directory, entry.name);
        if (entry.isDirectory()) await walk(filename);
        else if (entry.isFile() && /\.(prism|pzfx)$/i.test(filename)) files.push(filename);
      }
    } catch (error) { walkErrors.push({ directory, error: error.message }); }
  }
  await walk(path.resolve(root));
  const groups = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, 4) }, async () => {
    while (next < files.length) {
      const file = files[next++];
      try {
        const hash = sha256(await fs.readFile(file));
        const key = path.extname(file).toLowerCase() + ':' + hash;
        if (!groups.has(key)) groups.set(key, { hash, files: [] });
        groups.get(key).files.push(file);
      } catch (error) { readErrors.push({ file, error: error.message }); }
    }
  }));
  const jobs = [...groups.values()];
  jobs.forEach(group => group.files.sort());
  jobs.sort((a, b) => a.files[0].localeCompare(b.files[0]));
  return { paths: files.length, unique: jobs.length, walkErrors, readErrors, groups: jobs };
}

// Runs in the real application page with its ordinary dependencies, but
// stops at the inspection/admission boundary before creating graph owners.
async function inspect({ data, name }) {
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const file = new File([bytes], name);
  const errors = [];
  const result = await window.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
    inspectPrismOnly: true, suppressPrismBatch: true, renameTab: false,
    onRows: rows => ({ rows: rows.length, cols: rows[0]?.length }),
    onError: (error, message) => errors.push(String(error?.message || message || error))
  });
  if (!result || errors.length) return { status: 'inspection-failed', errors };
  const views = result.prismWorkspaceImport?.views || result.prismImportViews || [];
  const accepted = [], rejected = [];
  for (const view of views) {
    const record = { tableId: view.tableId, graphId: view.graphId, title: view.title,
      component: view.prismMeta?.component, reason: view.prismMeta?.unsupportedReason || '',
      viewKind: view.graphId ? 'native-graph' : view.tableId ? 'source-table' : 'document' };
    (view.prismMeta?.supported === false ? rejected : accepted).push(record);
  }
  // Admission and native dependency recognition are independent measurements.
  const nativeGraphLineage = (result.prismNativeGraphInventory || []).map(graph => ({
    graphId: graph.graphId, family: graph.nativeFamily, sourceStatus: graph.sourceStatus,
    sourceTableOwners: graph.sourceTableOwners, analysisUids: graph.analysisUids,
    plotBindingStatus: graph.plotBindingStatus,
    ...(graph.variableBinding ? { variableBinding: graph.variableBinding } : {})
  }));
  return { status: !accepted.length ? 'no-supported-views' : rejected.length ? 'partial' : 'admitted',
    accepted, rejected, nativeGraphLineage };
}

async function startServer(port) {
  const url = 'http://127.0.0.1:' + port;
  let occupied = false;
  try { await fetch(url); occupied = true; } catch { /* no listening server */ }
  if (occupied) throw new Error('Use an unused audit port.');
  const server = spawn(process.execPath, ['scripts/e2e-server.cjs', '--port', String(port)],
    { cwd: path.resolve(__dirname, '..'), stdio: 'ignore', windowsHide: true });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (server.exitCode != null) break;
    try { if ((await fetch(url + '/index.html')).ok) return { server, url }; } catch { /* starting */ }
    await new Promise(resolve => { setTimeout(resolve, 200); });
  }
  server.kill();
  throw new Error('Audit server did not start.');
}

async function main() {
  const [root, output, portText, workerText = '4'] = process.argv.slice(2);
  const concurrency = Number(workerText), port = Number(portText);
  if (!root || !output || !Number.isInteger(port) || port < 1024 || port > 65535
    || !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) {
    throw new Error('Provide input directory, fresh output directory, unused port and 1-8 workers.');
  }
  await fs.mkdir(output, { recursive: true });
  const resultPath = path.join(output, 'results.jsonl');
  await fs.writeFile(resultPath, '', { flag: 'wx' });
  const source = await inventory(root, concurrency);
  const { groups: jobs, ...countsBase } = source;
  await fs.writeFile(path.join(output, 'inventory.json'), JSON.stringify(source, null, 2));
  console.log('INVENTORY', JSON.stringify(countsBase));
  const { server, url } = await startServer(port);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const results = [];
    let next = 0, writeQueue = Promise.resolve();
    async function slot() {
      let context, page, served = 0;
      try {
        while (next < jobs.length) {
          // Claim the job before the first await: another browser slot can
          // exhaust the queue while this slot creates a new context.
          const group = jobs[next++], file = group.files[0];
          if (!page) {
            context = await browser.newContext();
            page = await context.newPage();
            page.on('dialog', dialog => dialog.accept().catch(() => {}));
            await installLocalCdnOverrides(page);
            await page.goto(url + '/index.html', { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => !!window.Shared?.tableImport?.openFile);
            served = 0;
          }
          let result, timer;
          try {
            const bytes = await fs.readFile(file);
            if (sha256(bytes) !== group.hash) throw new Error('File changed since inventory.');
            const timeout = new Promise(resolve => {
              timer = setTimeout(() => resolve({ status: 'timeout',
                errors: ['Chromium inspection exceeded 90 seconds.'] }), 90000);
            });
            result = await Promise.race([page.evaluate(inspect, {
              data: bytes.toString('base64'), name: path.basename(file)
            }), timeout]);
          } catch (error) { result = { status: 'execution-error', errors: [error.message] }; }
          finally { clearTimeout(timer); }
          const record = { ...group, ...result, environment: 'chromium-admission' };
          results.push(record);
          const completed = results.length;
          writeQueue = writeQueue.then(() => fs.appendFile(resultPath, JSON.stringify(record) + '\n'));
          await writeQueue;
          if (completed % 50 === 0 || completed === jobs.length) console.log('PROGRESS', completed, jobs.length);
          // Keep the decoded project cache bounded over a multi-thousand-file corpus.
          if (++served >= 100 || ['timeout', 'execution-error'].includes(result.status)) {
            await context.close();
            context = null;
            page = null;
          }
        }
      } finally { if (context) await context.close(); }
    }
    await Promise.all(Array.from({ length: concurrency }, slot));
    const counts = {}, pathCounts = {};
    for (const record of results) {
      counts[record.status] = (counts[record.status] || 0) + 1;
      pathCounts[record.status] = (pathCounts[record.status] || 0) + record.files.length;
    }
    const graphCoverage = { admitted: 0, rejected: 0, sourceOnlyProjects: 0 };
    for (const result of results) {
      const graphs = (result.accepted || []).filter(view => view.viewKind === 'native-graph');
      graphCoverage.admitted += graphs.length;
      graphCoverage.rejected += (result.rejected || []).filter(view => view.viewKind === 'native-graph').length;
      if (!graphs.length && (result.accepted || []).some(view => view.viewKind === 'source-table')) {
        graphCoverage.sourceOnlyProjects += 1;
      }
    }
    const lineageCoverage = {};
    for (const result of results) {
      for (const graph of result.nativeGraphLineage || []) {
        const family = graph.family || 'unknown';
        const status = graph.sourceStatus || 'unresolved';
        const familyCounts = lineageCoverage[family] ||= {};
        familyCounts[status] = (familyCounts[status] || 0) + 1;
      }
    }
    const summary = { ...countsBase, processed: results.length, counts, pathCounts, graphCoverage, lineageCoverage,
      scope: 'production Chromium inspection/admission; excludes mounted rendering' };
    await fs.writeFile(path.join(output, 'summary.json'), JSON.stringify(summary, null, 2));
    console.log('FINAL', JSON.stringify(summary));
  } finally { if (browser) await browser.close(); server.kill(); }
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
