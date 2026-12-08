'use strict';
// Native Prism G0 gate: source-hashed project identities and honest proof tiers.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { benchmarkG0 } = require('./audit-prism-compatibility-atlas.cjs');
const crypto = require('node:crypto');
(async () => {
  const atlas = process.argv[2];
  if (!atlas) throw Error('Usage: node scripts/test-prism-g0-acceptance.cjs NATIVE_ATLAS_ROOT');
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'graphitix-g0-test-'));
  try {
    const output = path.join(tmp, 'scorecard.json');
    const report = await benchmarkG0(path.resolve(atlas), { output });
    assert.equal(report.projects.length, 10);
    assert.equal(report.projects.reduce((n, p) => n + p.graphs.length, 0), 46);
    const graphs = report.projects.flatMap(project => project.graphs);
    // Known limitations, not fidelity passes. Pin each source graph, not just
    // a count, so a newly broken profile cannot replace an existing block.
    const expectedBlocks = new Map([
      ['user-confidence-bands/BD0EACC1-D6A4-468E-A514-CA68F699BE1C', /no verified source-backed plot records/],
      ['user-orc6-roc-analysis/461AB105-1EC4-4B0F-BA58-D074B76425A1', /multiple source tables/],
      ['user-orc6-roc-analysis/7A0231E0-A531-494E-9231-5CA1436D52B6', /analysis-derived datasets/],
      ['user-orc6-roc-analysis/95539D4D-395A-4316-8CB0-526FBBBD5A0D', /analysis-derived datasets/],
      ['portfolio-grid-lines/546B8CD8-3C58-4E13-A337-E114AFD6787F', /no editable source data sheet/]
    ]);
    const observedBlocks = [];
    for (const project of report.projects) for (const graph of project.graphs) {
      const key = `${project.seed}/${graph.graphId}`;
      const expected = expectedBlocks.get(key);
      assert.equal(graph.stages.E1, expected ? 'BLOCKED_BY_PROFILE' : 'PASS', key);
      if (expected) {
        assert.match(graph.unsupportedReason, expected, key);
        observedBlocks.push(key);
      }
    }
    assert.deepEqual(observedBlocks.sort(), [...expectedBlocks.keys()].sort());
    assert.ok(report.projects.every(project => /^[a-f0-9]{64}$/.test(project.sha256)));
    assert.ok(graphs.every(graph => ['E2','E3','E4','E5']
      .every(stage => graph.stages[stage] === 'NOT_TESTED')));
    const verified = report.projects.find(project => project.seed === 'user-example-prism-file-rich');
    const native = verified.graphs.find(graph => graph.graphId === '40F5908D-0D04-42F5-A257-3C00BCB526D5');
    assert.equal(native.stages.E1, 'PASS');
    const browserReceipt = path.join(tmp, 'browser.json');
    await fs.writeFile(browserReceipt, JSON.stringify({ records: [{
      seed: verified.seed, graphId: native.graphId,
      sha256: '0'.repeat(64), E2: 'PASS'
    }] }));
    await assert.rejects(benchmarkG0(path.resolve(atlas), {
      output, browserReceipt
    }), /(?:Stale browser receipt|Missing test provenance)/);
    const dummyLog = path.join(tmp, 'test-proof.log');
    await fs.writeFile(dummyLog, 'PASS: synthetic acceptance test of receipt guard only\n');
    const scriptPath = path.join(__dirname, 'test-prism-g0-acceptance.cjs');
    const digest = value => crypto.createHash('sha256').update(value).digest('hex');
    const validCheck = {script: 'scripts/test-prism-g0-acceptance.cjs',
      scriptSha256: digest(await fs.readFile(scriptPath)),
      outputLog: 'test-proof.log', outputSha256: digest(await fs.readFile(dummyLog))};
    await fs.writeFile(browserReceipt, JSON.stringify({ records: [{
      seed: verified.seed, graphId: native.graphId,
      sha256: verified.sha256, E2: 'PASS', E4: 'PASS',
      evidence: { checks: [validCheck] }
    }] }));
    await fs.writeFile(browserReceipt, JSON.stringify({ records: [{
      seed: verified.seed, graphId: native.graphId,
      sha256: '0'.repeat(64), E2: 'PASS', evidence: { checks: [validCheck] }
    }] }));
    await assert.rejects(benchmarkG0(path.resolve(atlas), {output, browserReceipt}),
      /Stale browser receipt/);
    await fs.writeFile(browserReceipt, JSON.stringify({ records: [{
      seed: verified.seed, graphId: native.graphId,
      sha256: verified.sha256, E2: 'PASS', E4: 'PASS',
      evidence: { checks: [validCheck] }
    }] }));
    const withReceipt = await benchmarkG0(path.resolve(atlas), {output, browserReceipt});
    const stamped = withReceipt.projects.find(project => project.seed === verified.seed).graphs
      .find(graph => graph.graphId === native.graphId);
    assert.equal(stamped.stages.E2, 'PASS');
    assert.equal(stamped.stages.E4, 'PASS');
    assert.ok(withReceipt.projects.flatMap(project => project.graphs)
      .filter(graph => graph.stages.E3 === 'PASS' || graph.stages.E5 === 'PASS').length === 0);
    await fs.writeFile(browserReceipt, JSON.stringify({ records: [{
      seed: verified.seed, graphId: native.graphId,
      sha256: verified.sha256, E4: 'PASS', evidence: { checks: [validCheck] }
    }] }));
    await assert.rejects(benchmarkG0(path.resolve(atlas), {output, browserReceipt}),
      /Reopen receipt requires a passed owner/);
    await fs.writeFile(browserReceipt, JSON.stringify({ records: [
      { seed: verified.seed, graphId: native.graphId, sha256: verified.sha256, E2: 'PASS', evidence: { checks: [validCheck] } },
      { seed: verified.seed, graphId: native.graphId, sha256: verified.sha256, E2: 'PASS', evidence: { checks: [validCheck] } }
    ] }));
    await assert.rejects(benchmarkG0(path.resolve(atlas), {output, browserReceipt}),
      /Duplicate browser receipt/);
    const blockedProject = report.projects.find(project => project.seed === 'user-confidence-bands');
    const blockedGraph = blockedProject.graphs.find(graph => graph.graphId === 'BD0EACC1-D6A4-468E-A514-CA68F699BE1C');
    await fs.writeFile(browserReceipt, JSON.stringify({ records: [{
      seed: blockedProject.seed, graphId: blockedGraph.graphId,
      sha256: blockedProject.sha256, E2: 'PASS', evidence: { checks: [validCheck] }
    }] }));
    await assert.rejects(benchmarkG0(path.resolve(atlas), {output, browserReceipt}),
      /Browser receipt contradicts structural import/);
    console.log('PASS: 10 native seed projects, 46 UUID-keyed graphs, 41 E1 admissions, 5 explicitly identified profile blocks; E2/E4 receipt guards; no inferred E3/E5');
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
