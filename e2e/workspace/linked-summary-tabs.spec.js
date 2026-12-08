'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

test.beforeEach(async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await page.waitForFunction(() => window.Main?.tabs?.publishNativeSummaryOwner && Main.session.getActiveTab());
});

// Controlled canonical sources: the genuine Prism transports are tested separately.
// This test uses the production publication, grid, shared history and archive paths.
async function exerciseLinkedSummaryOwners() {
  const { session, tabs, prismDocuments, sessionActions } = window.Main;
  const linked = session.linkedDatasetStore;
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const equal = (actual, expected, message) => assert(JSON.stringify(actual) === JSON.stringify(expected),
    `${message}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  const plan = Shared.tableImport.planIndependentSummaryCopy;
  const store = session.workspaceState;
  const nativeSeries = ['A', 'B', 'C'].map((id, i) => ({ title: id, subcolumns: [
    [10 + i, 20 + i, 30 + i], [2 + i, 3 + i, 4 + i], [6 + i, 7 + i, 8 + i]
  ].map((values, j) => ({ values, source: { datasetUid: id, subcolumnIndex: j } })) }));
  const native = (tableType, graphCopies) => ({ source: 'native-prism-table', sheetId: tableType,
    canonicalModel: { sourceFormat: 'prism', tableType, dataFormat: 'y_sd_n',
      ...(tableType === 'xy' ? { xFormat: 'numbers', x: { title: 'Dose', subcolumns: [
        { values: [0, 1, 2], source: { datasetUid: 'X', role: 'x' } }
      ] } } : tableType === 'grouped' ? { rowTitles: { title: 'Condition', subcolumns: [
        { values: ['Day 1', 'Day 2', 'Day 3'], source: { datasetUid: 'Labels', role: 'row-title' } }
      ] } } : {}), sourceYSeries: tableType === 'column' ? nativeSeries.map(series => ({ ...series,
        subcolumns: series.subcolumns.map(column => ({ ...column, values: column.values.slice(0, 1) })) })) : nativeSeries },
    summaryGraphCopies: graphCopies });
  const grouped = native('grouped', [
    { id: 'grouped-A', component: 'box', graphType: 'bar', datasetIds: ['B', 'A'] },
    { id: 'grouped-B', component: 'box', graphType: 'bar', datasetIds: ['B'] }
  ]);
  const xy = native('xy', [
    { id: 'xy-A', component: 'scatter', graphType: 'scatter', datasetIds: ['A', 'B'] },
    { id: 'xy-B', component: 'line', graphType: 'line', datasetIds: ['B'] }
  ]);
  const column = native('column', [
    { id: 'column-A', component: 'box', graphType: 'bar', datasetIds: ['B', 'A'] },
    { id: 'column-B', component: 'box', graphType: 'bar', datasetIds: ['B'] }
  ]);
  const file = new File(['controlled canonical source'], 'controlled-summary.prism');
  const op = prismDocuments.beginImportOperation(file);
  const owners = [];
  try {
    for (const source of [grouped, xy, column]) {
      for (const graph of source.summaryGraphCopies) {
        const p = plan(source, graph.id);
        const owner = await tabs.publishNativeSummaryOwner(p, graph.component, graph.id, op,
          { file, tableId: source.sheetId });
        assert(owner, 'Native summary owner was not published');
        owners.push(owner);
      }
    }
  } finally { prismDocuments.endImportOperation(op); }
  const [a, b, scatter, line, columnA, columnB] = owners;
  const groupId = a.datasetId, xyId = scatter.datasetId, columnId = columnA.datasetId;
  assert(groupId === b.datasetId && xyId === line.datasetId && groupId !== xyId, 'Canonical source identity');
  assert(columnId === columnB.datasetId && columnId !== groupId && columnId !== xyId, 'Column source identity');
  assert(linked.datasetCount() === 3, 'Only three physical sources should exist');
  assert(owners.every(tab => !tab.prismBinding && !prismDocuments.getSaveAvailability(tab.id).available), 'Writeback granted prematurely');
  async function activate(owner) {
    await Promise.resolve(tabs.activateTab(owner.id));
    assert(session.getActiveTab() === owner && !owner.activationError, 'Owner activation failed');
    const grid = Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
    assert(grid, 'Mounted grid missing');
    return grid;
  }
  const source = id => linked.get(id);
  const matrix = grid => grid.getSummarySourcePayload().matrix;
  let grid = await activate(a);
  assert(Components.box.setSummaryDisplaySettings(a.id, { metric: 'sem', confidenceLevel: 0.95 }), 'Owner display change failed');
  grid = await activate(b);
  equal(Components.box.getSummaryDisplaySettings(b.id).metric, 'entered', 'Display settings leaked');
  const initial = source(groupId);
  grid.setDataAtCell(2, 0, 100, 'edit');
  equal(source(groupId).cells[1][4], 100, 'Mean edit did not commit');
  const changed = source(groupId);
  grid.setDataAtCell(3, 0, -1, 'edit');
  grid.setDataAtCell(4, 0, 2.5, 'edit');
  equal(source(groupId), changed, 'Invalid edits changed source');
  assert(grid.loadData(matrix(grid), { source: 'edit', recordUndo: true }) === false, 'Whole replacement admitted');
  grid = await activate(a);
  equal(matrix(grid)[2][0], 100, 'Sibling did not reproject');
  equal(matrix(grid)[2][3], 10, 'Unrelated dataset changed');
  equal(Components.box.getSummaryDisplaySettings(a.id).metric, 'sem', 'Owner display lost');
  const before = matrix(grid);
  grid.setDataAtCell([[1, 0, 'Conflict A'], [1, 3, 'Conflict B']], 'paste');
  equal(matrix(grid), before, 'Conflicting repeated source edits mutated the grid');
  assert(grid.undo(), 'Shared undo failed from sibling');
  equal(source(groupId).cells, initial.cells, 'Shared undo did not restore data');
  assert(grid.redo(), 'Shared redo failed from sibling');
  equal(source(groupId).cells, changed.cells, 'Shared redo did not restore data');
  grid.setDataAtCell([[1, 0, 'Renamed'], [1, 3, 'Renamed']], 'edit');
  equal(matrix(grid)[1][0], 'Renamed', 'Origin label not updated');
  equal(matrix(grid)[1][3], 'Renamed', 'Repeated label not updated');
  grid = await activate(b);
  equal(matrix(grid)[1][0], 'Renamed', 'Sibling label not updated');
  // A categorical condition is a shared physical row, despite being a
  // column in each Box projection. The owner selects its own dataset subset.
  const beforeConditions = source(groupId);
  grid.applyExclusions({ rows: [], cols: [1], cells: [[3, 1]] });
  assert(session.canAlterLinkedSummaryAxis(grid, 1, 'condition'), 'Condition command unavailable');
  assert(session.alterLinkedSummaryAxis(grid, 1, 'condition', 'before'), 'Condition insertion failed');
  const addedCondition = source(groupId);
  equal(addedCondition.rowIds, [beforeConditions.rowIds[0], beforeConditions.rowIds[1], beforeConditions.nextRowId, ...beforeConditions.rowIds.slice(2)], 'Condition identities shifted');
  equal(matrix(grid)[2], [100, '', 21, 31], 'Origin condition projection incorrect');
  equal(grid.exportExclusions().cols, [2], 'Condition exclusion did not follow identity');
  grid = await activate(a);
  equal(matrix(grid)[2], [100, '', 21, 31, 10, '', 20, 30], 'Sibling condition projection incorrect');
  equal(grid.exportExclusions().cols, [], 'Sibling exclusion leaked');
  equal(Components.box.getSummaryDisplaySettings(a.id).metric, 'sem', 'Sibling display lost');
  assert(grid.undo(), 'Undo condition insertion failed');
  equal(source(groupId).cells, beforeConditions.cells, 'Undo condition insertion lost source values');
  assert(grid.redo(), 'Redo condition insertion failed');
  equal(source(groupId).cells, addedCondition.cells, 'Redo condition insertion lost identities');
  grid.setDataAtCell([[2,1,55],[3,1,2],[4,1,8]], 'edit');
  grid = await activate(b);
  equal(matrix(grid)[2], [100, 55, 21, 31], 'Inserted condition edit did not propagate');
  const beforeConditionDelete = source(groupId);
  assert(session.alterLinkedSummaryAxis(grid, 2, 'condition', 'delete'), 'Condition deletion failed');
  equal(grid.exportExclusions().cols, [], 'Deleted condition exclusion remained');
  grid = await activate(a);
  equal(matrix(grid)[2], [100,55,31,10,'',30], 'Deleted condition remained in sibling');
  assert(grid.undo(), 'Undo condition deletion failed');
  equal(source(groupId).cells, beforeConditionDelete.cells, 'Undo condition deletion lost hidden dataset values');
  grid = await activate(b);
  equal(grid.exportExclusions().cols, [2], 'Undo condition deletion did not restore exclusion');
  // Dataset insertion changes only the originating graph's selected blocks.
  const beforeDataset = source(groupId);
  assert(!session.canAlterLinkedSummaryAxis(grid, 0, 'dataset', 'delete'), 'Deletion of sibling sole dataset admitted');
  const palette = owner => Components.box.getPayload({ tabId: owner.id, reason: 'test-summary-palette' }).config.colors;
  const setPalette = (owner, colors) => {
    const payload = Components.box.getPayload({ tabId: owner.id, reason: 'test-summary-palette' });
    const next = { ...payload, config: { ...payload.config, colorMode: 'individual', colors } };
    session.commitTabPayload(owner, next, { reason: 'test-summary-palette', origin: 'user' });
    assert(Components.box.applyColorSchemePayload(next,
      { tab: owner, tabId: owner.id, colorSchemeOnly: true, styleOnly: true, skipDataLoad: true, skipPayloadSizing: true, viewOnly: true, reason: 'test-summary-palette' }), 'Palette update failed');
  };
  setPalette(b, ['#6c3483']);
  const paletteB = palette(b).slice(0,1);
  equal(paletteB, ['#6c3483'], 'Palette B not installed');
  grid = await activate(a);
  setPalette(a, ['#2471a3', '#cb4335']);
  const paletteA = palette(a).slice(0, 2);
  assert(paletteA[0] !== paletteA[1], 'Distinct group palette not installed');
  assert(session.canAlterLinkedSummaryAxis(grid, 0, 'dataset'), 'Dataset command unavailable');
  assert(session.alterLinkedSummaryAxis(grid, 0, 'dataset', 'before'), 'Dataset insertion failed');
  const addedDataset = source(groupId);
  equal(addedDataset.columnIds.length, beforeDataset.columnIds.length + 3, 'Physical role block not inserted');
  equal(matrix(grid)[2], ['', '', '', '', 100,55,21,31,10,'',20,30], 'Origin dataset block projection incorrect');
  equal(palette(a).slice(1,3), paletteA, 'Group palette did not follow native identity');
  grid = await activate(b);
  equal(matrix(grid)[2], [100,55,21,31], 'Sibling dataset selection changed');
  equal(palette(b).slice(0,1), paletteB, 'Sibling palette changed');
  assert(grid.undo(), 'Dataset insertion undo failed from sibling');
  equal(source(groupId).cells, beforeDataset.cells, 'Dataset undo changed physical values');
  assert(grid.redo(), 'Dataset insertion redo failed from sibling');
  equal(source(groupId).cells, addedDataset.cells, 'Dataset redo changed physical values');
  grid = await activate(a);
  equal(matrix(grid)[2], ['', '', '', '', 100,55,21,31,10,'',20,30], 'Dataset redo lost origin selection');
  grid.setDataAtCell([[2,0,45],[3,0,1.5],[4,0,10]], 'edit');
  const beforeDatasetDelete = source(groupId);
  assert(session.alterLinkedSummaryAxis(grid, 8, 'dataset', 'delete'), 'Dataset deletion failed');
  equal(matrix(grid)[2], [45,'','','',100,55,21,31], 'Dataset deletion removed wrong block');
  grid = await activate(b);
  equal(matrix(grid)[2], [100,55,21,31], 'Dataset deletion affected unrelated sibling selection');
  assert(grid.undo(), 'Dataset deletion undo failed');
  equal(source(groupId).cells, beforeDatasetDelete.cells, 'Dataset deletion undo lost hidden values');
  grid = await activate(a);
  equal(matrix(grid)[2], [45,'','','',100,55,21,31,10,'',20,30], 'Dataset deletion undo lost owner selection');
  equal(palette(a).slice(1,3), paletteA, 'Dataset deletion undo lost group palette');
  grid = await activate(columnA);
  assert(session.canAlterLinkedSummaryAxis(grid, 1, 'dataset'), 'Column dataset command unavailable');
  assert(!session.canAlterLinkedSummaryAxis(grid, 1, 'condition'), 'Column condition command incorrectly admitted');
  assert(session.alterLinkedSummaryAxis(grid, 1, 'dataset', 'after'), 'Column dataset insertion failed');
  equal(matrix(grid)[1], [11,10,''], 'Column dataset projection incorrect');
  grid.setDataAtCell([[1,2,63],[2,2,4],[3,2,8]], 'edit');
  const columnBeforeDelete = source(columnId);
  assert(session.alterLinkedSummaryAxis(grid, 1, 'dataset', 'delete'), 'Column dataset deletion failed');
  equal(matrix(grid)[1], [11,63], 'Column deletion removed wrong dataset');
  grid = await activate(columnB);
  equal(matrix(grid)[1], [11], 'Column sibling selection changed');
  assert(grid.undo(), 'Column deletion undo failed');
  equal(source(columnId).cells, columnBeforeDelete.cells, 'Column deletion undo lost hidden values');
  grid = await activate(columnA);
  equal(matrix(grid)[1], [11,10,63], 'Column deletion undo lost owner selection');
  grid = await activate(scatter);
  const xyStyles = owner => Components[owner.type].getPayload({ tabId: owner.id, reason: 'test-xy-style' }).config;
  const setXYStyles = (owner, patch) => {
    const component = Components[owner.type];
    const payload = component.getPayload({ tabId: owner.id, reason: 'test-xy-style' });
    const next = { ...payload, config: { ...payload.config, ...patch } };
    session.commitTabPayload(owner, next, { reason: 'test-xy-style', origin: 'user' });
    assert(component.applyColorSchemePayload(next,
      { tab: owner, tabId: owner.id, colorSchemeOnly: true, styleOnly: true, skipDataLoad: true, skipPayloadSizing: true, viewOnly: true, reason: 'test-xy-style' }), 'XY style update failed');
  };
  setXYStyles(scatter, { labelStyles: { 'group:0': { fill: '#2471a3' }, 'group:1': { fill: '#cb4335' } } });
  const scatterFills = () => Object.fromEntries(Object.entries(xyStyles(scatter).labelStyles).map(([k,v]) => [k,v.fill]));
  equal(scatterFills()['group:0'], '#2471a3', 'Scatter style not installed');
  equal(scatterFills()['group:1'], '#cb4335', 'Scatter style not installed');
  const beforeXYBlocks = source(xyId);
  assert(session.canAlterLinkedSummaryAxis(grid, 1, 'dataset', 'before'), 'Scatter dataset command unavailable');
  assert(!session.canAlterLinkedSummaryAxis(grid, 4, 'dataset', 'delete'), 'Deletion of Line sole dataset admitted');
  assert(session.alterLinkedSummaryAxis(grid, 1, 'dataset', 'before'), 'Scatter dataset insertion failed');
  const insertedXYBlock = source(xyId);
  equal(insertedXYBlock.columnIds.length, beforeXYBlocks.columnIds.length + 3, 'XY role block width incorrect');
  equal(matrix(grid)[1], [0,'','','',10,2,6,11,3,7], 'Scatter insertion projection incorrect');
  equal(scatterFills()['group:1'], '#2471a3', 'Scatter style did not follow A');
  equal(scatterFills()['group:2'], '#cb4335', 'Scatter style did not follow B');
  grid = await activate(line);
  equal(matrix(grid)[1], [0,11,3,7], 'XY sibling selection changed');
  assert(grid.undo(), 'XY block undo from sibling failed');
  equal(source(xyId).cells, beforeXYBlocks.cells, 'XY block undo lost hidden values');
  assert(grid.redo(), 'XY block redo from sibling failed');
  equal(source(xyId).cells, insertedXYBlock.cells, 'XY block redo changed source');
  grid = await activate(scatter);
  assert(session.alterLinkedSummaryAxis(grid, 4, 'dataset', 'delete'), 'Scatter dataset deletion failed');
  equal(matrix(grid)[1], [0,'','','',11,3,7], 'Scatter deleted wrong block');
  equal(scatterFills()['group:1'], '#cb4335', 'Scatter style did not follow B on deletion');
  grid = await activate(line);
  assert(grid.undo(), 'XY deletion undo from sibling failed');
  assert(grid.undo(), 'XY insertion undo from sibling failed');
  equal(source(xyId).cells, beforeXYBlocks.cells, 'XY history did not restore original source');
  setXYStyles(line, { seriesStyles: { 'group:0': { color: '#6c3483' } },
    overlayStyles: { ...xyStyles(line).overlayStyles, bySeries: { 'group:0': { trend: { color: '#6c3483' } } } } });
  const lineOverlayColor = index => xyStyles(line).overlayStyles.bySeries[`group:${index}`]?.trend?.color;
  equal(lineOverlayColor(0), '#6c3483', 'Line overlay style not installed');
  assert(session.alterLinkedSummaryAxis(grid, 1, 'dataset', 'before'), 'Line dataset insertion failed');
  equal(matrix(grid)[1], [0,'','','',11,3,7], 'Line insertion projection incorrect');
  equal(lineOverlayColor(1), '#6c3483', 'Line overlay style did not follow dataset');
  grid = await activate(scatter);
  equal(matrix(grid)[1], [0,10,2,6,11,3,7], 'Line insertion changed Scatter selection');
  assert(grid.undo(), 'Line insertion undo from sibling failed');
  equal(source(xyId).cells, beforeXYBlocks.cells, 'Line insertion undo lost source');
  grid = await activate(line);
  grid.setDataAtCell(1, 1, 77, 'edit');
  grid.setDataAtCell(1, 0, 0.25, 'edit');
  const lineMatrixBeforePeerEdit = matrix(grid);
  equal(lineMatrixBeforePeerEdit.length, 4, 'Fixed XY geometry acquired padded rows');
  const lineStats = () => Components.line.getPayload({ tabId: line.id, reason: 'test-linked-summary-stats' }).config.stats;
  const waitUntil = async (predicate, message) => {
    const deadline = Date.now() + 10000;
    while (!predicate()) {
      if (Date.now() >= deadline) throw new Error(message);
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  };
  const root = Shared.workspaceTabs.getMountedRoot(line.id, 'line');
  const compute = root.querySelector('[id="lineComputeStats"]');
  await waitUntil(() => !compute.disabled, 'Line statistics did not become available');
  compute.click();
  await waitUntil(() => lineStats().hasResults && lineStats().lastRunVersion > 0, 'Line statistics not computed');
  const beforeFitBlock = source(xyId);
  assert(session.alterLinkedSummaryAxis(grid, 1, 'dataset', 'after'), 'Line block edit after fitting failed');
  assert(!lineStats().hasResults || lineStats().lastRunVersion !== lineStats().version, 'Structural edit retained obsolete results');
  assert(grid.undo(), 'Undo Line block after fit failed');
  equal(source(xyId).cells, beforeFitBlock.cells, 'Line fit-history block edit lost source values');
  await waitUntil(() => !compute.disabled, 'Line statistics not available after block history');
  compute.click();
  await waitUntil(() => lineStats().hasResults && lineStats().lastRunVersion > 0
    && lineStats().lastRunVersion === lineStats().version, 'Line statistics not recomputed after block history');
  const computed = lineStats();
  grid = await activate(scatter);
  equal(matrix(grid)[1][4], 77, 'Cross-component Y edit not projected');
  equal(matrix(grid)[1][0], 0.25, 'Cross-component X edit not projected');
  equal(matrix(grid)[1][1], 10, 'Unselected XY dataset changed');
  grid.setDataAtCell(2, 4, 95, 'edit');
  grid = await activate(line);
  await waitUntil(() => lineStats().lastRunVersion !== computed.lastRunVersion
    || lineStats().signature !== computed.signature || !lineStats().hasResults, 'Peer edit left obsolete statistics current');
  const invalidated = lineStats();
  assert(!invalidated.hasResults || invalidated.lastRunVersion !== invalidated.version,
    'Obsolete statistics still reported as current');
  equal(matrix(grid)[2][1], 95, 'Peer edit not projected');
  const beforeRows = source(xyId);
  grid.applyExclusions({ rows: [2], cols: [], cells: [] });
  assert(grid.alter('insert_row_above', 2, 1, 'test-linked-summary-row'), 'Insert row failed');
  const inserted = source(xyId);
  equal(inserted.rowIds, [beforeRows.rowIds[0], beforeRows.rowIds[1], beforeRows.nextRowId, ...beforeRows.rowIds.slice(2)], 'Physical identities shifted');
  equal(matrix(grid)[2], ['', '', '', ''], 'New observation is not blank');
  equal(grid.exportExclusions().rows, [3], 'Line exclusion did not follow row identity');
  grid = await activate(scatter);
  equal(matrix(grid)[3][4], 95, 'Scatter row did not follow physical insertion');
  equal(grid.exportExclusions().rows, [], 'Line exclusion leaked into Scatter');
  assert(grid.undo(), 'Undo insertion from sibling failed');
  equal(source(xyId).cells, beforeRows.cells, 'Undo did not restore original source');
  assert(grid.redo(), 'Redo insertion from sibling failed');
  equal(source(xyId).cells, inserted.cells, 'Redo did not restore new source');
  grid.setDataAtCell([[2, 0, 0.5], [2, 4, 42], [2, 5, 2], [2, 6, 6]], 'edit');
  grid = await activate(line);
  equal(matrix(grid)[2], [0.5, 42, 2, 6], 'Inserted row edit not shared');
  equal(grid.exportExclusions().rows, [3], 'Line exclusion lost through history');
  const beforeDelete = source(xyId);
  assert(grid.alter('remove_row', 3, 1, 'test-linked-summary-row'), 'Delete row failed');
  equal(grid.exportExclusions().rows, [], 'Deleted row exclusion survived');
  grid = await activate(scatter);
  assert(grid.undo(), 'Undo deletion from sibling failed');
  equal(source(xyId).cells, beforeDelete.cells, 'Undo deletion lost hidden dataset values');
  grid = await activate(line);
  equal(grid.exportExclusions().rows, [3], 'Undo deletion lost Line exclusion');
  grid.applyExclusions({ rows: [], cols: [], cells: [] });
  assert(!grid.alter('remove_row', 1, matrix(grid).length - 1, 'test-linked-summary-row'), 'Removing every observation should be rejected');
  assert(!grid.alter('insert_col_right', 1, 1, 'test-linked-summary-row'), 'Partial role-block change admitted');
  const lineMatrix = matrix(grid);
  await waitUntil(() => !compute.disabled, 'Line statistics not available after row history');
  compute.click();
  await waitUntil(() => lineStats().hasResults && lineStats().lastRunVersion > 0
    && lineStats().lastRunVersion === lineStats().version, 'Line statistics not recomputed');
  const currentStats = lineStats();
  const beforeArchive = owners.map(owner => {
    session.projectLinkedDatasetTab(owner);
    return { title: owner.title, type: owner.type, data: owner.payload.data, schema: owner.payload.config.inputData,
      display: owner.payload.config.summaryDisplay, datasetId: owner.datasetId };
  });
  const context = tabs.getSessionActionsContext();
  const blob = await sessionActions.buildWorkspaceArchiveBlob(context, { useWorker: false,
    captureRenderCacheBeforeSnapshot: false, includeRenderCacheInSnapshot: false });
  assert(blob instanceof Blob, 'Workspace archive was not produced');
  const parsed = await Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer());
  equal(parsed.manifest.datasets.length, 3, 'Archive duplicated canonical sources');
  await sessionActions.applyArchiveBlob(context, blob, { fileName: 'controlled-summary.graph', loadMode: 'replace' });
  const reopened = store.tabs.filter(tab => !tab.isWelcome);
  equal(reopened.map(owner => ({ title: owner.title, type: owner.type, data: owner.payload.data,
    schema: owner.payload.config.inputData, display: owner.payload.config.summaryDisplay, datasetId: owner.datasetId })),
  beforeArchive, 'Mounted archive reopening changed owner data/settings');
  assert(linked.datasetCount() === 3, 'Hydrated source count changed');
  const reopenedLine = reopened.find(owner => owner.type === 'line');
  grid = await activate(reopenedLine);
  equal(matrix(grid), lineMatrix, 'Reopened XY owner geometry or values changed');
  const reopenedStats = Components.line.getPayload({ tabId: reopenedLine.id, reason: 'test-summary-reopened-stats' }).config.stats;
  assert(reopenedStats.hasResults && reopenedStats.lastRunVersion > 0, 'Reopened computed statistics lost');
  equal(reopenedStats.signature, currentStats.signature, 'Reopened statistical identity changed');
  equal(xyStyles(reopenedLine).overlayStyles.bySeries['group:0']?.trend?.color, '#6c3483', 'Reopened Line overlay style changed');
  const reopenedScatter = reopened.find(owner => owner.type === 'scatter');
  grid.setDataAtCell(2, 1, 96, 'edit');
  grid = await activate(reopenedScatter);
  equal(matrix(grid)[2][4], 96, 'Reopened linked source edit did not propagate');
  equal(xyStyles(reopenedScatter).labelStyles['group:0']?.fill, '#2471a3', 'Reopened Scatter style A changed');
  equal(xyStyles(reopenedScatter).labelStyles['group:1']?.fill, '#cb4335', 'Reopened Scatter style B changed');
  grid = await activate(reopenedLine);
  return { owners: reopened.length, sources: linked.datasetCount(), lineId: reopenedLine.id,
    scatterId: reopenedScatter.id, lineMatrix: matrix(grid) };
}

test('native typed summary owners share data but not settings across mounted history and archives', async ({ page }) => {
  test.setTimeout(120_000);
  const result = await page.evaluate(exerciseLinkedSummaryOwners);
  expect(result).toMatchObject({ owners: 6, sources: 3 });
  const titleCell = page.locator('.ag-floating-top .ag-cell[col-id="c1"]:visible').first();
  await titleCell.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Insert dataset before (select in this graph)', exact: true }).click();
  await expect.poll(() => page.evaluate(() => Main.session.getActiveTab().payload.config.inputData.datasets)).toBe(2);
  expect(await page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const grid = Shared.hot.__tabTablePools.line.byTab[tab.id].instance;
    return grid.undo() && grid.getSummarySourcePayload().schema.datasets === 1;
  })).toBe(true);
  await page.locator(`.workspace-tab[data-tab-id="${result.lineId}"]`).click({ button: 'right' });
  await page.locator('#tabContextUnlink').click();
  const detached = await page.evaluate(({lineId,scatterId}) => {
    const session = Main.session;
    const line = session.workspaceState.tabs.find(tab => tab.id === lineId);
    const scatter = session.workspaceState.tabs.find(tab => tab.id === scatterId);
    const grid = Shared.hot.__tabTablePools.line.byTab[lineId].instance;
    const before = line.payload.data;
    grid.setDataAtCell(1, 1, 123, 'edit');
    return { datasetId: line.datasetId, before, independent: grid.getSummarySourcePayload().matrix[1][1],
      canonical: session.linkedDatasetStore.get(scatter.datasetId).cells[1][4] };
  }, result);
  expect(detached).toEqual({ datasetId: null, before: result.lineMatrix, independent: 123, canonical: 77 });
});

// Keep genuine graph records; change only the entered Y transport to moments.
// This is an admission/control fixture, not a Prism-authored summary oracle.
for (const extension of ['prism', 'pzfx']) {
  test(`fixed entered-summary ${extension} opens through the ordinary project picker`, async ({ page }) => {
    test.setTimeout(60_000);
    const fs = require('node:fs');
    const path = require('node:path');
    const fixture = fs.readFileSync(path.join(__dirname,
      `../../__tests__/fixtures/prism-binary/v10/controlled/grouped-individual-2-bar-bidirectional.${extension}`));
    const moments = values => {
      const x = values.filter(v => String(v).trim()).map(Number);
      if (!x.length) return ['', '', ''];
      const mean = x.reduce((sum, v) => sum + v, 0) / x.length;
      return [mean, x.length > 1 ? Math.sqrt(x.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (x.length - 1)) : '', x.length];
    };
    let buffer;
    if (extension === 'prism') {
      const JSZip = require('../../libs/jszip.min.js');
      const zip = await JSZip.loadAsync(fixture);
      for (const entry of Object.values(zip.files)) {
        if (entry.dir) continue;
        if (entry.name.startsWith('data/sets/') && entry.name.endsWith('.json')) {
          const object = JSON.parse(await entry.async('string'));
          if (object.format === 'y_replicates') { object.format = 'y_sd_n'; zip.file(entry.name, JSON.stringify(object)); }
        } else if (entry.name.endsWith('/sheet.json')) {
          const object = JSON.parse(await entry.async('string'));
          if (object.table?.dataFormat === 'y_replicates') { object.table.dataFormat = 'y_sd_n'; zip.file(entry.name, JSON.stringify(object)); }
        } else if (entry.name.endsWith('/data.csv')) {
          const csv = (await entry.async('string')).trimEnd().split(/\r?\n/).map(line => {
            // This fixed bundled fixture has unquoted labels and two triplicate blocks.
            const cells = line.split(',');
            if (cells.length !== 7) throw new Error('Controlled fixture geometry changed');
            return [cells[0], ...moments(cells.slice(1, 4)), ...moments(cells.slice(4, 7))].join(',');
          }).join('\n') + '\n';
          zip.file(entry.name, csv);
        }
      }
      buffer = await zip.generateAsync({ type: 'nodebuffer' });
    } else {
      const xml = await page.evaluate(source => {
        const doc = new DOMParser().parseFromString(source, 'application/xml');
        const table = doc.getElementsByTagName('Table')[0];
        table.setAttribute('YFormat', 'SDN');
        for (const y of table.getElementsByTagName('YColumn')) {
          const columns = [...y.getElementsByTagName('Subcolumn')].map(col => [...col.getElementsByTagName('d')]);
          if (columns.length !== 3) throw new Error('Controlled fixture geometry changed');
          for (let row = 0; row < columns[0].length; row++) {
            const values = columns.map(col => col[row].textContent).filter(v => v.trim()).map(Number);
            const mean = values.reduce((a, b) => a + b, 0) / values.length;
            const sd = Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1));
            const summary = values.length ? [mean, values.length > 1 ? sd : '', values.length] : ['', '', ''];
            columns.forEach((col, i) => { col[row].textContent = String(summary[i]); });
          }
        }
        return new XMLSerializer().serializeToString(doc);
      }, fixture.toString('utf8'));
      buffer = Buffer.from(xml);
    }
    await page.locator('#welcomeGraphFileInput').setInputFiles({ name: `controlled-summary.${extension}`,
      mimeType: 'application/octet-stream', buffer });
    await expect.poll(() => page.evaluate(() => Main.session.workspaceState.tabs
      .filter(tab => tab.datasetId && tab.payload?.config?.inputData).length), { timeout: 45_000 }).toBe(1);
    await page.waitForFunction(() => !Main.session.workspaceState.prismImportOperation?.active);
    const owner = await page.evaluate(() => {
      const tab = Main.session.workspaceState.tabs.find(tab => tab.datasetId && tab.payload?.config?.inputData);
      return { id: tab.id, values: tab.payload.data.slice(2).map(row => Number(row[0])),
        sourceCount: Main.session.linkedDatasetStore.datasetCount(), write: Main.prismDocuments.getSaveAvailability(tab.id).available,
        retained: tab.prismBinding?.retentionOnly === true, proof: tab.prismBinding?.savebackProof != null };
    });
    expect(owner).toMatchObject({ values: [21, 2, 3], sourceCount: 1, write: false, retained: true, proof: false });
    const titleCell = page.locator('.ag-floating-top .ag-cell[col-id="c0"]:visible').first();
    await titleCell.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Insert condition before (all linked graphs)', exact: true }).click();
    await expect.poll(() => page.evaluate(() => Main.session.getActiveTab().payload.config.inputData.conditionsPerGroup)).toBe(4);
    await titleCell.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Insert dataset before (select in this graph)', exact: true }).click();
    await expect.poll(() => page.evaluate(() => Main.session.getActiveTab().payload.config.inputData.datasets)).toBe(12);
    const undone = await page.evaluate(() => {
      const tab = Main.session.getActiveTab(), grid = Shared.hot.__tabTablePools.box.byTab[tab.id].instance;
      return grid.undo() && grid.undo() && grid.getSummarySourcePayload().schema.datasets === 6;
    });
    expect(undone).toBe(true);
    // Even a sole fixed summary owner must be able to detach for unsupported schema changes.
    await page.locator(`.workspace-tab[data-tab-id="${owner.id}"]`).click({ button: 'right' });
    await expect(page.locator('#tabContextUnlink')).toBeVisible();
    await page.locator('#tabContextUnlink').click();
    expect(await page.evaluate(id => {
      const tab = Main.session.workspaceState.tabs.find(tab => tab.id === id);
      return { datasetId: tab.datasetId, binding: tab.prismBinding };
    }, owner.id)).toEqual({ datasetId: null, binding: null });
  });
}
