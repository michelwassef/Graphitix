'use strict';

// Read-only parity check using the production importer and real Chromium.
// node scripts/check-prism-format-parity.cjs --input <folder> --project <name[,name]>
// Optional: --format prism|pzfx for a single-transport render/reopen proof.
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../e2e/helpers/vendorOverrides');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../e2e/helpers/archiveDriver');

const ROOT = path.resolve(__dirname, '..');
const argument = name => process.argv[process.argv.indexOf(name) + 1];
const input = path.resolve(process.argv.includes('--input') ? argument('--input') : 'C:/Users/Michel/Documents/testfiles');
const projects = process.argv.includes('--project') ? argument('--project').split(',') : null;
const output = path.resolve(process.argv.includes('--output') ? argument('--output') : 'artifacts/prism-format-parity');
const formatsRequested = (process.argv.includes('--format') ? argument('--format').split(',') : ['prism', 'pzfx'])
  .map(value => String(value).trim().toLowerCase()).filter(Boolean);
assert.ok(formatsRequested.length > 0 && formatsRequested.every(value => ['prism', 'pzfx'].includes(value)),
  '--format must contain prism and/or pzfx');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const graphSvgSelector = type => type === 'heatmap'
  ? '#heatmapPage:not([hidden]) #heatmapSvg'
  : `#${type}Page:not([hidden]) #${type}Plot svg`;

async function startServer() {
  const reservation = net.createServer();
  await new Promise(resolve => { reservation.listen(0, '127.0.0.1', resolve); });
  const port = reservation.address().port;
  await new Promise(resolve => { reservation.close(resolve); });
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts/e2e-server.cjs'), '--port', String(port)], {
    cwd: ROOT, stdio: 'ignore', windowsHide: true
  });
  const url = `http://127.0.0.1:${port}`;
  const expectedHash = hash(await fs.readFile(path.join(ROOT, 'index.html')));
  for(let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(`${url}/index.html`);
      if(response.ok) {
        assert.equal(hash(Buffer.from(await response.arrayBuffer())), expectedHash, 'Server must serve this checkout');
        return { process: child, url };
      }
    } catch(error) {
      if(error.code === 'ERR_ASSERTION') throw error;
    }
    if(child.exitCode != null) throw new Error('Local server exited before becoming ready');
    await new Promise(resolve => { setTimeout(resolve, 100); });
  }
  child.kill();
  throw new Error('Local server did not become ready');
}

async function inspect(page, filename) {
  const bytes = await fs.readFile(filename);
  return page.evaluate(async ({ name, base64 }) => {
    const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    const file = new File([bytes], name);
    async function open(options) {
      const input = document.createElement('input'); input.type = 'file';
      const transfer = new DataTransfer(); transfer.items.add(file); input.files = transfer.files;
      const errors = [];
      const result = await window.Shared.tableImport.openFile(input, {
        ...options, suppressPrismBatch: true,
        onRows: rows => ({ importedRows: rows }), onError: error => errors.push(String(error?.message || error))
      });
      if(errors.length || !result) throw new Error(`Import failed: ${name}; graph ${options.prismGraphId || '(index)'}; ${errors.join('; ')}`);
      return result;
    }
    const index = await open({ inspectPrismOnly: true });
    const views = index.prismWorkspaceImport?.views || index.prismImportViews || [];
    const result = [];
    for(const view of views) {
      const viewGraphId = String(view.graphId || '');
      if(view.prismMeta?.supported === false) {
        result.push({
          key: `${view.prismMeta?.component || 'unsupported'}:${viewGraphId || view.title}`,
          graphId: viewGraphId,
          title: view.title,
          component: view.prismMeta?.component || '',
          graphType: view.prismMeta?.graphType || '',
          supported: false,
          unsupportedReason: String(view.prismMeta?.unsupportedReason || 'native-view-not-supported'),
          data: [],
          style: { title: '', x: '', y: '', axes: {}, fonts: {}, series: [] }
        });
        continue;
      }
      // Typed summaries are admitted by the workspace planner. Use its exact
      // typed source and native presentation, not a second raw-table parse.
      const parsed = view.summaryPlan ? {
        prismMeta: {...view.prismMeta, graphId:viewGraphId},
        importedRows: view.summaryPlan.matrix,
        prismStyle: view.summaryPlan.graph?.presentation
      } : await open({
        prismTableId: view.tableId,
        prismGraphId: view.graphId,
        componentKey: view.prismMeta?.component || ''
      });
      const style = parsed.prismStyle || {};
      const graphId = String(parsed.prismMeta?.graphId || view.graphId || '');
      result.push({
        key: `${parsed.prismMeta.component}:${graphId || style.sourceSheetName || view.title}`,
        graphId,
        supported: true,
        title: view.title, component: parsed.prismMeta.component,
        graphType: parsed.prismMeta.graphType,
        data: parsed.importedRows,
        style: {
          title: style.title, x: style.xLabel, y: style.yLabel,
          axes: window.Shared.tableImport.resolvePrismAxisStyle(style),
          nativeFrame: style.graphFrameGeometry || null,
          fonts: window.Shared.tableImport.resolvePrismFontStyles(style),
          ...(view.summaryPlan ? { summarySchema:view.summaryPlan.schema, summaryDisplay:view.summaryPlan.graph?.settings || {}, exclusions:view.summaryPlan.exclusions } : {}),
          series: (style.seriesStyles || []).filter(item => item.role !== 'reference').map(item => ({
            title: item.dataSetTitle, legend: item.legendLabel || '', index: item.dataSetIndex,
            shape: item.shape, size: item.symbolSize, visible: item.symbolVisible,
            symbol: item.symbolColor, border: item.symbolBorderColor, fill: item.fillColor,
            line: item.lineColor, width: item.lineThickness, summaryWidth: item.summaryLineThickness
          }))
        }
      });
    }
    return result;
  }, { name: path.basename(filename), base64: bytes.toString('base64') });
}

async function isXmlPzfx(filename){
  const bytes = await fs.readFile(filename);
  const head = bytes.subarray(0, Math.min(bytes.length, 4096)).toString('utf8');
  return /<GraphPadPrismFile\b/i.test(head);
}

async function captureOwnerSnapshots(page) {
  return page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome)
    .map(tab => ({
      id: tab.id, type: tab.type, title: tab.title,
      config: tab.payload?.config,
      liveConfig: window.Components[tab.type].getPayload({ tabId: tab.id, tab })?.config
    })));
}

function ownerSemanticSnapshots(snapshots) {
  return snapshots.map(({ id, ...snapshot }) => JSON.parse(JSON.stringify(snapshot)))
    .sort((left, right) => `${left.type}:${left.title}`.localeCompare(`${right.type}:${right.title}`));
}

function compareNativeFrame(nativeFrame, layout){
  const nativePlot = nativeFrame?.plot;
  const renderedPlot = layout?.plot;
  if(!nativePlot || !renderedPlot) return null;
  const delta = ['x', 'y', 'width', 'height'].reduce((result, key) => {
    result[key] = Number((Number(renderedPlot[key]) - Number(nativePlot[key])).toFixed(4));
    return result;
  }, {});
  return {
    native: nativePlot,
    rendered: renderedPlot,
    delta,
    withinTwoPixels: Object.values(delta).every(value => Math.abs(value) <= 2)
  };
}

function semanticHash(value) {
  return hash(Buffer.from(JSON.stringify(value)));
}

function occurrenceKey(items, item) {
  const base = `${item.type}:${item.title}`;
  const index = items.slice(0, items.indexOf(item)).filter(candidate =>
    candidate.type === item.type && candidate.title === item.title).length;
  return `${base}#${index}`;
}

function byOccurrence(items) {
  return Object.fromEntries(items.map(item => [occurrenceKey(items, item), item]));
}

function byNativeGraphId(items) {
  return Object.fromEntries(items.map(item => [
    item.graphId ? `${item.type}:${item.graphId}` : occurrenceKey(items, item), item
  ]));
}

async function render(page, filename, expected, prefix) {
  const failures = [];
  page.on('pageerror', error => { failures.push(error.message); console.log(`PAGE ERROR: ${error.message}`); });
  page.on('console', message => { if(message.type() === 'error') console.log(`CONSOLE ERROR: ${message.text().slice(0, 250)}`); });
  page.on('dialog', dialog => { console.log(`DIALOG ${path.basename(filename)}: ${dialog.message().slice(0, 250)}`); return dialog.accept(); });
  // Observe the actual import transaction. The first table's completion event
  // is neither a batch receipt nor guaranteed for directly published owners.
  await page.evaluate(() => {
    const api = window.Main.prismDocuments;
    const begin = api.beginImportOperation;
    const end = api.endImportOperation;
    let observed = null;
    window.__prismParityBatch = null;
    api.beginImportOperation = function (...args) {
      const operation = begin.apply(this, args);
      observed = operation;
      return operation;
    };
    api.endImportOperation = function (operation) {
      const result = end.call(this, operation);
      if (operation === observed && !operation.active) {
        window.__prismParityBatch = { done: true, aborted: operation.aborted === true };
        api.beginImportOperation = begin;
        api.endImportOperation = end;
      }
      return result;
    };
  });
  await page.locator('#welcomeGraphFileInput').setInputFiles(filename);
  await page.waitForFunction(() => window.__prismParityBatch?.done, null, { timeout:120000 });
  assert.equal(await page.evaluate(() => window.__prismParityBatch.aborted), false, 'Batch import must finish without rollback');
  await page.waitForFunction(count => {
    const tabs = window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome
      && String(tab.prismBinding?.graphId || ''));
    const active = window.Main.session.getActiveTab();
    return tabs.length === count && tabs.every(tab => tab.payload?.data?.length > 1)
      && window.Components[active.type]?.isIdleForSnapshot?.() === true;
  },
    expected.length, { timeout: 120000 });
  const captures = await captureGraphs(page, expected, prefix);
  await fs.writeFile(path.join(output, `${prefix}-graphs.json`), JSON.stringify(captures, null, 2));
  const owners = await captureOwnerSnapshots(page);
  await fs.writeFile(path.join(output, `${prefix}-owners.json`), JSON.stringify(owners, null, 2));
  const archive = await buildWorkspaceArchive(page, { scope:'workspace', snapshotKind:'document-snapshot' });
  await fs.writeFile(path.join(output, `${prefix}.graph`), Buffer.from(archive.base64, 'base64'));
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'));
  await page.waitForFunction(count => {
    const tabs = window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome
      && String(tab.prismBinding?.graphId || ''));
    return tabs.length === count && tabs.every(tab => tab.payload?.data?.length > 1);
  }, expected.length, { timeout:120000 });
  const reopened = await captureGraphs(page, expected, `${prefix}-reopened`);
  await fs.writeFile(path.join(output, `${prefix}-reopened-graphs.json`), JSON.stringify(reopened, null, 2));
  const reopenedOwners = await captureOwnerSnapshots(page);
  await fs.writeFile(path.join(output, `${prefix}-reopened-owners.json`), JSON.stringify(reopenedOwners, null, 2));
  const sceneBefore = byNativeGraphId(captures);
  const sceneAfter = byNativeGraphId(reopened);
  assert.deepEqual(sceneAfter, sceneBefore, 'Archive reopen must preserve rendered graphs');
  const ownerBefore = ownerSemanticSnapshots(owners);
  const ownerAfter = ownerSemanticSnapshots(reopenedOwners);
  assert.deepEqual(ownerAfter, ownerBefore, 'Archive reopen must preserve owner state');
  const reopenReceipt = {
    version: 1,
    source: path.basename(filename),
    graphCount: captures.length,
    graphKeys: Object.keys(sceneBefore).sort(),
    ownerCount: ownerBefore.length,
    initial: {
      ownerStateHash: semanticHash(ownerBefore),
      renderedSceneHash: semanticHash(sceneBefore)
    },
    reopened: {
      ownerStateHash: semanticHash(ownerAfter),
      renderedSceneHash: semanticHash(sceneAfter)
    },
    comparisons: {
      ownerStateEqual: true,
      renderedSceneEqual: true
    }
  };
  await fs.writeFile(path.join(output, `${prefix}-reopen-receipt.json`), JSON.stringify(reopenReceipt, null, 2));
  assert.deepEqual(failures, [], 'No browser errors');
  return { captures, reopenReceipt };
}

async function captureGraphs(page, expected, prefix) {
    const tabs = await page.evaluate(() => window.Main.session.workspaceState.tabs
      .filter(tab => tab && !tab.isWelcome && typeof tab.type === 'string' && tab.type
        && String(tab.prismBinding?.graphId || ''))
      .map(tab => ({ id: tab.id, type: tab.type, title: tab.title,
        graphId: String(tab.prismBinding?.graphId || '') })));
  const captures = [];
  for(const [index, tab] of tabs.entries()) {
    await page.locator(`#workspaceTabsList [data-tab-id="${tab.id}"]`).click();
    await page.evaluate(async ({ id, type }) => {
      const component = await window.Main.components.ensureComponent(type, { ensureOptions: { tabId: id } });
      const result = await component.awaitReadyForSnapshot({ tabId: id, reason: 'prism-format-parity', settleFrames: 3 });
      if(result?.ok === false || result?.ready === false) throw new Error(`Graph did not settle: ${id}`);
    }, tab);
    const selector = graphSvgSelector(tab.type);
    await page.waitForFunction(({ type }) => {
      const selector = type === 'heatmap'
        ? '#heatmapPage:not([hidden]) #heatmapSvg'
        : `#${type}Page:not([hidden]) #${type}Plot svg`;
      const svg = document.querySelector(selector);
      return !!svg && window.Components[type].isIdleForSnapshot() === true;
    }, tab, { timeout: 60000 });
    const model = await page.evaluate(({ id, type, title, graphId }) => {
      const root = window.Shared.workspaceTabs.getMountedRoot(id, type);
      const svg = root.querySelector(type === 'heatmap' ? '#heatmapSvg' : `#${type}Plot svg`);
      const box = svg.closest('.svgbox');
      const seriesNodes = Array.from(svg.querySelectorAll('[data-series]'));
      const legendEntries = Array.from(svg.querySelectorAll('[data-legend-key]')).map(node => ({
        key: node.getAttribute('data-legend-key') || '',
        text: node.textContent?.trim() || '',
        line: node.getAttribute('data-legend-line') || '',
        marker: node.getAttribute('data-legend-marker') || '',
        swatch: node.getAttribute('data-legend-swatch') || ''
      }));
      const plotValues = ['cartesianPlotX', 'cartesianPlotY', 'cartesianPlotWidth', 'cartesianPlotHeight']
        .map(key => Number(svg.dataset[key]));
      const hasCartesianPlot = plotValues.every(Number.isFinite);
      return {
        title: svg.querySelector('[data-font-role="graphTitle"]')?.textContent || '', type, graphId,
        labels: Object.fromEntries(['graphTitle','xTitle','yTitle'].map(role => [role,
          svg.querySelector(`[data-font-role="${role}"]`)?.textContent || ''])),
        axes: { x: Number(box.dataset.cartesianAxisLengthX), y: Number(box.dataset.cartesianAxisLengthY) },
        layout: {
          plot: hasCartesianPlot ? {
            x: plotValues[0], y: plotValues[1], width: plotValues[2], height: plotValues[3]
          } : null,
          legend: svg.querySelector('[data-legend-origin-x]') ? {
            x: Number(svg.querySelector('[data-legend-origin-x]').getAttribute('data-legend-origin-x')),
            y: Number(svg.querySelector('[data-legend-origin-y]').getAttribute('data-legend-origin-y')),
            width: Number(svg.querySelector('[data-legend-content-width]').getAttribute('data-legend-content-width')),
            height: Number(svg.querySelector('[data-legend-content-height]').getAttribute('data-legend-content-height'))
          } : null,
          markerRadii: Array.from(svg.querySelectorAll('[data-plot-point]')).map(node => Number(node.getAttribute('r')))
            .filter(Number.isFinite).slice(0, 16)
        },
        frame: {
          svg: {
            width: svg.getAttribute('width') || '', height: svg.getAttribute('height') || '',
            viewBox: svg.getAttribute('viewBox') || ''
          },
          box: { width: box.dataset.svgWidth || '', height: box.dataset.svgHeight || '' }
        },
        plotObjectIds: [...new Set(Array.from(svg.querySelectorAll('[data-plot-object-id]'))
          .map(node => node.getAttribute('data-plot-object-id')).filter(Boolean))].sort(),
        marks: {
          seriesCount: seriesNodes.length,
          pointCount: svg.querySelectorAll('[data-plot-point="1"], [data-line-point-interaction], [data-individual="true"]').length,
          circleCount: svg.querySelectorAll('circle').length,
          rectCount: svg.querySelectorAll('rect').length,
          pathCount: svg.querySelectorAll('path').length
        },
        curves: Array.from(svg.querySelectorAll('path[data-series]')).map(node => ({
          name: node.getAttribute('data-series'), color: node.getAttribute('stroke'),
          fill: node.getAttribute('fill'), width: node.getAttribute('stroke-width'),
          opacity: node.getAttribute('opacity'), d: node.getAttribute('d')
        })),
        legendEntries,
        fonts: window.Shared.fontControls.exportScopeStyles(type, { tabId: id })
      };
    }, tab);
    const graphIdMatches = tab.graphId
      ? expected.filter(graph => graph.component === tab.type && graph.graphId === tab.graphId)
      : [];
    const keyMatches = expected.filter(graph => graph.key === `${tab.type}:${tab.title}`);
    const tabTitleMatches = expected.filter(graph => graph.component === tab.type && graph.title === tab.title);
    const matches = graphIdMatches.length === 1
      ? graphIdMatches
      : (keyMatches.length === 1
        ? keyMatches
      : (tabTitleMatches.length === 1
        ? tabTitleMatches
        : expected.filter(graph => (graph.style.title || graph.title) === model.labels.graphTitle
          && graph.component === tab.type)));
    assert.equal(matches.length, 1, `${tab.title}: graph identity must be unique (${matches.map(graph => `${graph.title}|${graph.component}`).join(', ')})`);
    const graph = matches[0];
    model.nativeFrame = graph.style.nativeFrame || null;
    model.layoutComparison = compareNativeFrame(model.nativeFrame, model.layout);
    const expectedGraphTitle = graph.style.title || graph.title;
    // Hidden native text remains part of the semantic import, but must not be
    // required in the rendered projection for parity.
    if(graph.style.fonts?.graphTitle?.hidden !== true){
      assert.equal(model.labels.graphTitle, expectedGraphTitle, `${tab.title}: rendered graph title`);
    }
    if(String(graph.style.y || '').trim() && graph.style.fonts?.yTitle?.hidden !== true){
      assert.equal(model.labels.yTitle, graph.style.y, `${tab.title}: rendered Y title`);
    }
    const target = graph.style.axes.axisTargetPx;
    if(target && tab.type !== 'pie') for(const axis of ['x','y']) {
      if(Math.abs(model.axes[axis] - target[axis]) > 1 && process.env.PRISM_PARITY_DEBUG_BOX === '1'){
        const debugState = await page.evaluate(({ id, type }) => {
          const tabState = window.Main?.session?.workspaceState?.tabs?.find(item => item.id === id) || null;
          const root = window.Shared.workspaceTabs.getMountedRoot(id, type);
          const svg = root?.querySelector?.(`#${type}Plot svg`);
          const box = svg?.closest?.('.svgbox');
          return {
            idle: window.Components?.[type]?.isIdleForSnapshot?.({ tabId: id }),
            tabRuntime: tabState?.runtime || null,
            svg: svg ? {
              axisX: svg.dataset.cartesianAxisLengthX || null,
              axisY: svg.dataset.cartesianAxisLengthY || null,
              plotX: svg.dataset.cartesianPlotX || null,
              plotY: svg.dataset.cartesianPlotY || null,
              plotWidth: svg.dataset.cartesianPlotWidth || null,
              plotHeight: svg.dataset.cartesianPlotHeight || null
            } : null,
            box: box ? {
              graphWidth: box.dataset.graphWidthPx || null,
              graphHeight: box.dataset.graphHeightPx || null,
              resizerBaseWidth: box.dataset.resizerBaseWidth || null,
              resizerBaseHeight: box.dataset.resizerBaseHeight || null
            } : null
          };
        }, { id: tab.id, type: tab.type });
        console.error('PRISM_PARITY_DEBUG_BOX', JSON.stringify({ model, target, debugState }));
      }
      assert.ok(Math.abs(model.axes[axis] - target[axis]) <= 1,
        `${tab.title}: ${axis.toUpperCase()} axis length ${model.axes[axis]} versus ${target[axis]}`);
    }
    const image = page.locator(selector);
    let settled = false;
    let previous;
    for(let attempt = 0; attempt < 8; attempt++) {
      const current = await image.screenshot({ animations: 'disabled' });
      if(previous && current.equals(previous)) {
        await fs.writeFile(path.join(output, `${prefix}-${index + 1}.png`), current);
        settled = true; break;
      }
      previous = current;
      await page.waitForTimeout(150);
    }
    assert.ok(settled, `${tab.title}: screenshot must be stable`);
    captures.push(model);
  }
  return captures;
}

async function main() {
  await fs.mkdir(output, { recursive: true });
  const files = await fs.readdir(input);
  const projectNames = [...new Set(files.filter(name => /\.(?:prism|pzfx)$/i.test(name))
    .map(name => name.replace(/\.(?:prism|pzfx)$/i, '')))]
    .filter(name => (!projects || projects.includes(name))
      && formatsRequested.every(extension => files.includes(`${name}.${extension}`)));
  assert.ok(projectNames.length, 'No matching Prism projects');
  const server = await startServer();
  const browser = await chromium.launch();
  const report = [];
  let current = null;
  try {
    for(const project of projectNames) {
      if(formatsRequested.includes('pzfx')){
        const pzfxFilename = path.join(input, `${project}.pzfx`);
        if(!(await isXmlPzfx(pzfxFilename))){
          console.log(`SKIP ${project}: .pzfx is not an XML Prism project`);
          report.push({ project, graphs: 0, status: 'skipped-invalid-pzfx', sourceDifferences: [] });
          continue;
        }
      }
      const formats = [];
      for(const extension of formatsRequested) {
        current = { project, extension, stage:'import-and-reopen' };
        const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
        await installLocalCdnOverrides(page);
        await page.goto(`${server.url}/index.html`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => !!window.Shared?.tableImport);
        const filename = path.join(input, `${project}.${extension}`);
        console.log(`Inspect ${project}.${extension}`);
        const graphs = await inspect(page, filename);
        await fs.writeFile(path.join(output, `${project}-${extension}-semantics.json`), JSON.stringify(graphs, null, 2));
        const supportedGraphs = graphs.filter(graph => graph.supported !== false && graph.graphId);
        console.log(`Render ${project}.${extension}: ${supportedGraphs.length} supported graph-backed views; ${graphs.length - supportedGraphs.length} retained non-rendered views`);
        let renderResult;
        try {
          renderResult = await render(page, filename, supportedGraphs, `${project}-${extension}`);
        } catch(error) {
          const diagnostic = await page.evaluate(() => (window.Main?.session?.workspaceState?.tabs || []).map(tab => ({
            id:tab.id, type:tab.type, title:tab.title, rows:tab.payload?.data?.length,
            config:tab.payload?.config, binding:tab.prismBinding,
            idle: tab.type && window.Components?.[tab.type]?.isIdleForSnapshot?.({ tabId: tab.id }),
            projectionTabId: tab.type === 'heatmap' ? window.Components?.heatmap?.__boundTabId || null : null,
            heatmapDrawRuntime: tab.type === 'heatmap'
              ? window.Main?.session?.workspaceState?.tabs?.find(item => item.id === tab.id)?.runtime?.timers?.drawRuntime || null
              : null
          })));
          await fs.writeFile(path.join(output, 'failure.json'), JSON.stringify({ project, extension, error:error.message, diagnostic }, null, 2));
          await page.screenshot({ path:path.join(output,'failure.png') });
          throw error;
        }
        formats.push({ extension, graphs, supportedGraphs, captures: renderResult.captures, reopen: renderResult.reopenReceipt });
        await fs.writeFile(path.join(output, `${project}-${extension}-rendered.json`), JSON.stringify(renderResult.captures, null, 2));
        await page.close();
      }
      current = { project, stage:'format-comparison' };
      if(formats.length === 1){
        report.push({ project, graphs: formats[0].supportedGraphs.length,
          inspectedViews: { [formats[0].extension]: formats[0].graphs.length },
          unsupportedViews: { [formats[0].extension]: formats[0].graphs
            .filter(graph => graph.supported === false)
            .map(graph => ({ title: graph.title, graphId: graph.graphId, reason: graph.unsupportedReason })) },
          status: 'passed-single-transport', sourceDifferences: [],
          reopen: { [formats[0].extension]: formats[0].reopen } });
        console.log(`PASS ${project}: ${formats[0].supportedGraphs.length} supported ${formats[0].extension} graph-backed views; single-transport proof`);
        continue;
      }
      const byOccurrenceGraphs = graphs => byOccurrence(graphs);
      const sourceDifferences = [];
      const left = byOccurrenceGraphs(formats[0].supportedGraphs), right = byOccurrenceGraphs(formats[1].supportedGraphs);
      for(const key of Object.keys(left)) {
        if(!right[key]) continue;
        const prismCache = left[key].style.axes.autoRanges;
        const pzfxCache = right[key].style.axes.autoRanges;
        if(JSON.stringify(prismCache) !== JSON.stringify(pzfxCache)) sourceDifferences.push({ key,
          field:'cachedAutomaticRanges', prism:prismCache, pzfx:pzfxCache });
      }
      const semantic = graphs => Object.fromEntries(Object.entries(byOccurrenceGraphs(graphs)).map(([key, graph]) => {
        const result = JSON.parse(JSON.stringify(graph));
        result.data = result.data.map((row, index) => index === 0 ? row : row.map(value =>
          typeof value === 'string' && /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value.trim()) ? Number(value) : value));
        // Prism and PZFX can encode the same visible text as explicit false
        // versus the default absent visibility flag. Compare effective state.
        Object.values(result.style?.fonts || {}).forEach(font => {
          if(font && typeof font === 'object' && font.hidden === false) delete font.hidden;
        });
        // Automatically calculated bounds are caches, not manual graph settings.
        // Report their source differences explicitly, while checking all ranges
        // that Prism marks manual and every consumed style/data field strictly.
        delete result.style.axes.autoRanges;
        delete result.key;
        delete result.graphId;
        return [key,result];
      }));
      assert.deepEqual(semantic(formats[0].supportedGraphs), semantic(formats[1].supportedGraphs), `${project}: formats must import equivalently`);
      const comparableCaptures = captures => Object.fromEntries(
        Object.entries(byOccurrence(captures)).map(([key, capture]) => {
          const comparable = { ...capture };
          delete comparable.graphId;
          return [key, comparable];
        })
      );
      assert.deepEqual(comparableCaptures(formats[0].captures), comparableCaptures(formats[1].captures),
        `${project}: rendered graph settings must match`);
      report.push({ project, graphs: formats[0].supportedGraphs.length,
        inspectedViews: Object.fromEntries(formats.map(format => [format.extension, format.graphs.length])),
        unsupportedViews: Object.fromEntries(formats.map(format => [format.extension,
          format.graphs.filter(graph => graph.supported === false).map(graph => ({ title: graph.title, graphId: graph.graphId, reason: graph.unsupportedReason }))])),
        status: sourceDifferences.length ? 'passed-with-source-differences' : 'passed',
        sourceDifferences, reopen: Object.fromEntries(formats.map(format => [format.extension, format.reopen])) });
      console.log(`PASS ${project}: ${formats[0].supportedGraphs.length} supported graph-backed views; ${sourceDifferences.length} source cache differences`);
    }
  } catch(error) {
    report.push({ ...current, status:'failed', reason:error.message.split('\n')[0] });
    await fs.writeFile(path.join(output, 'comparison-failure.json'), JSON.stringify({ ...current, detail:error.message }, null, 2));
    throw error;
  } finally {
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    await browser.close(); server.process.kill();
  }
}

main().catch(error => { console.error(error.message.split('\n')[0]); process.exitCode = 1; });
