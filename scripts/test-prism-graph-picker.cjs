#!/usr/bin/env node
'use strict';
// Controlled native graph-picker regression. Supply the original private
// Prism projects and the mounted audit artifacts; no user data is distributed.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const [corpus, artifacts] = process.argv.slice(2);
if (!corpus || !artifacts) throw new Error('Usage: node scripts/test-prism-graph-picker.cjs <native-project-directory> <mounted-audit-directory>');

(async () => {
  const report = JSON.parse(await fs.readFile(path.join(artifacts, 'graphitix-imports.json'), 'utf8'));
  const counts = { native: 0, admitted: 0, captured: 0 };
  const expected = new Map([
    ['Column.prism', [18, 12]], ['Grouped.prism', [45, 18]], ['XY.prism', [8, 7]],
    ['Survival.prism', [8, 1]], ['Parts-of-whole.prism', [5, 3]],
    ['Contingency.prism', [6, 0]], ['Nested.prism', [6, 0]], ['Multiple-variables.prism', [1, 0]]
  ]);
  const tabs = new Map();
  for (const [file, [nativeCount, admittedCount]] of expected) {
    const { result, errors } = await inspectFile(path.join(corpus, file));
    assert.deepEqual(errors, [], file);
    const views = result.prismImportViews.filter(view => view.graphId);
    const admitted = views.filter(view => view.prismMeta.supported);
    assert.equal(views.length, nativeCount, file);
    assert.equal(admitted.length, admittedCount, file);
    const project = report.projects.find(item => item.project === file);
    assert.ok(project, file);
    assert.deepEqual(project.pageErrors || [], [], file);
    assert.deepEqual(project.failedImports || [], [], file);
    assert.equal(project.tabs.length, admittedCount, file);
    assert.deepEqual(project.tabs.map(tab => tab.graphAssociation.graphSheetId).sort(),
      admitted.map(view => view.graphId).sort(), file);
    for (const tab of project.tabs) {
      assert.equal(tab.captureStatus, 'captured', tab.title);
      const svg = await fs.readFile(path.join(artifacts, tab.svgFile), 'utf8');
      const document = new JSDOM(svg, { contentType: 'image/svg+xml' }).window.document;
      tabs.set(file + ':' + tab.title, { tab, document });
      counts.captured++;
    }
    counts.native += nativeCount;
    counts.admitted += admittedCount;
  }
  for (const name of ['Before-after', 'Before-after (horizontal)']) {
    const { tab, document } = tabs.get('Column.prism:' + name);
    assert.equal(tab.component, 'box');
    assert.equal(tab.styleConfig.graphType, 'strip');
    assert.equal(tab.nativeStyle.connectRows, true);
    assert.ok(document.querySelector('[data-box-point-connections]'), name);
  }
  for (const [file, names] of [
    ['Column.prism', ['Box & whiskers','Violin plot','Box & whiskers (horizontal)','Violin plot (horizontal)']],
    ['Grouped.prism', ['Interleaved box & whiskers','Separated box & whiskers','Interleaved violin','Separated violin',
      'Interleaved box & whiskers (horizontal)','Separated box & whiskers (horizontal)',
      'Interleaved violin (horizontal)','Separated violin (horizontal)']]
  ]) {
    for (const name of names) {
      const { tab } = tabs.get(file + ':' + name);
      assert.equal(tab.styleConfig.graphType, name.toLowerCase().includes('violin') ? 'violin' : 'box');
      assert.equal(tab.styleConfig.pointMode, 'none', name);
    }
  }
  for (const name of ['Interleaved bars (horizontal)','Separated bar graph (horizontal)','Stacked bars (horizontal)']) {
    const { tab } = tabs.get('Grouped.prism:' + name);
    assert.equal(tab.styleConfig.axis.categoriesBottomUp, true, name);
  }
  for (const name of ['Points with error bars', 'Points and lines with error bars',
    'Connecting line with error bars', 'Area fill with error bars']) {
    const { tab, document } = tabs.get('XY.prism:' + name);
    assert.ok(Math.abs(Number(tab.styleConfig.errorBarWidth) - 1.438) < 1e-9, name);
    const marks = [...document.querySelectorAll(tab.component === 'scatter'
      ? '[data-scatter-error-bar]' : 'g[stroke][stroke-width][stroke-linecap="square"]')]
      .filter(mark => mark.tagName === 'path' || mark.querySelector('path'));
    assert.ok(marks.length, name);
    assert.ok(marks.every(mark => Math.abs(Number(mark.getAttribute('stroke-width')) - 1.438) < 1e-9), name);
  }
  const area = tabs.get('XY.prism:Area fill with error bars');
  assert.equal(area.tab.styleConfig.displayMode, 'area');
  assert.equal(area.document.querySelectorAll('[data-render-mode="area-fill"]').length, 2);
  const stack = tabs.get('Parts-of-whole.prism:Vertical slices');
  const segments = [...stack.document.querySelectorAll('rect[data-pie-trace-mode="stacked"]')];
  assert.deepEqual(segments.map(node => node.getAttribute('data-pie-trace-label')), ['A','B','C','D']);
  assert.ok(segments.every((node, index) => !index || Number(node.getAttribute('y')) > Number(segments[index-1].getAttribute('y'))));
  assert.deepEqual(counts, { native: 97, admitted: 41, captured: 41 });
  console.log('PASS native graph-picker admission, source identities and mounted marks:', counts);
})().catch(error => { console.error(error); process.exitCode = 1; });
