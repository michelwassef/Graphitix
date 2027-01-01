'use strict';
const { workspaceTabTarget } = require('../helpers/uiDriver');
const { privateWitnessUnavailable } = require('../helpers/privateWitness');

const path = require('path');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');

const FIXTURES = path.resolve(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled');
const GROUPED_LINE_FIXTURE = path.resolve(__dirname,
  '../../__tests__/fixtures/prism-binary/v10/saveback/line-replicates-exchange-native.prism');
const GROUPED_SCATTER_FIXTURE = path.resolve(__dirname,
  '../../__tests__/fixtures/prism-binary/v10/saveback/scatter-exchange-native.prism');
const XY_SUMMARY_FIXTURE = path.resolve(__dirname,
  '../../__tests__/fixtures/prism-binary/v10/summary/XY-summary-baseline.prism');
const CASES = [
  {
    type: 'line', plot: 'linePlot',
    first: 'line-graph-yaxis-range-probe.prism',
    second: 'line-graph.prism',
    frames: [[220, 380], [200, 400]],
    expected: [
      { manual: [220, 380], hint: null, tickInterval: 40, tickStart: 220 },
      { manual: null, hint: [200, 400], tickInterval: 50, tickStart: 200 }
    ]
  },
  {
    type: 'scatter', plot: 'scatterPlot',
    first: 'scatter-graph.prism',
    second: 'linear-replicates-individual-1715.prism',
    frames: [[200, 400], [0, 80]],
    expected: [
      { manual: null, hint: [200, 400], tickInterval: 50, tickStart: 200 },
      { manual: null, hint: [0, 80], tickInterval: 20, tickStart: 0 }
    ]
  }
];

const activeTabId = page => page.evaluate(() => window.Main.session.workspaceState.activeTabId);

test('Scatter source observation colours and labels survive owner switching and archive reopen', async ({ page }) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const fixture = await require('../../test-support/prismObservationFixture').makeObservationFixture();
  await page.locator('#welcomeGraphFileInput').setInputFiles({ name: 'observation-presentation.prism',
    mimeType: 'application/octet-stream', buffer: fixture.buffer });
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.type)).toBe('scatter');
  await waitForComponentOwnerReady(page, 'scatter', { requireIdle: true, requireMountedRoot: true, requirePublished: true });
  const firstId = await activeTabId(page);
  const sourceId = await page.evaluate(() => window.Main.session.getActiveTab().datasetId);
  const snapshot = async () => page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    const owner = window.Components.scatter.__testHooks.getSession(tab.id);
    const svg = document.querySelector('#scatterPlot svg');
    return { observations: owner.state.prismDatasetPresentation.filter(record => record.observations),
      selectedRows: owner.state.selection.selectedRows,
      checkedRows: window.Components.scatter.__getActiveHot().gridApi.getSelectedNodes()
        .map(node => node.data.__rowIndex).sort((a, b) => a - b),
      labels: [...svg.querySelectorAll('[data-layer="point-labels"] text')].map(node => ({
        text: node.textContent, x: Number(node.getAttribute('x')), y: Number(node.getAttribute('y')) })),
      red: svg.querySelectorAll('[fill="#fb0106"]').length,
      pointFills: [...svg.querySelectorAll('[data-scatter-point-interaction]')]
        .map(node => node.getAttribute('fill')?.toLowerCase()) };
  });
  await expect.poll(async () => (await snapshot()).red).toBe(1);
  let before = await snapshot();
  expect(before.observations[0].observations).toHaveLength(10);
  expect(before.labels).toHaveLength(9);
  expect(before.selectedRows).toHaveLength(9);
  expect(before.checkedRows).toEqual(before.selectedRows);
  expect(before.labels.filter(label => label.text === 'duplicate')).toHaveLength(2);
  const bluePoint = page.locator('#scatterPlot [data-plot-point][fill="#0000ff"]');
  await bluePoint.dispatchEvent('click');
  await page.getByRole('button', { name: 'Fill / shape', exact: true }).click();
  await page.getByRole('button', { name: 'Standard colors color #FFC000', exact: true }).click();
  const editedFills = before.pointFills.map(fill => fill === '#0000ff' ? '#ffc000' : fill);
  const pointFills = async () => (await snapshot()).pointFills;
  await expect.poll(pointFills).toEqual(editedFills);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.Shared.undoManager.undo());
  await expect.poll(pointFills).toEqual(before.pointFills);
  await page.evaluate(() => window.Shared.undoManager.redo());
  await expect.poll(pointFills).toEqual(editedFills);
  before = await snapshot();
  await page.locator('#addWorkspaceTab').click();
  const secondId = await importFromWelcome(page, 'scatter-graph.prism', 'scatter');
  expect((await snapshot()).red).toBe(0);
  expect((await snapshot()).labels).toHaveLength(0);
  await activate(page, firstId, 'scatter');
  expect(await snapshot()).toEqual(before);
  const highlightedPoint = page.locator('#scatterPlot svg [fill="#FFC000" i][data-plot-point]');
  await highlightedPoint.click({ button: 'right' });
  await expect(page.locator('.scatter-point-context-menu button[data-action="toggle-label"]')).toHaveText('Remove label');
  await page.locator('.scatter-point-context-menu button[data-action="toggle-label"]').click();
  await expect.poll(async () => (await snapshot()).checkedRows).not.toContain(2);
  await expect.poll(async () => (await snapshot()).labels.length).toBe(8);
  before = await snapshot();
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'observation-presentation' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'scatter' });
  const first = await page.evaluate(sourceId => window.Main.session.workspaceState.tabs
    .find(tab => tab.datasetId === sourceId), sourceId);
  expect(first).toBeTruthy();
  await activate(page, first.id, 'scatter');
  expect(await snapshot()).toEqual(before);
  // AG Grid row-index excludes the table header; physical source row 2 is
  // its second data row, at visible index 1.
  await page.locator('#scatterHot .ag-row[row-index="1"] .ag-selection-checkbox').click();
  await expect.poll(async () => (await snapshot()).checkedRows.length).toBe(9);
  expect((await snapshot()).checkedRows).toContain(2);
  await expect.poll(async () => (await snapshot()).selectedRows.length).toBe(9);
  await expect.poll(async () => (await snapshot()).labels.length).toBe(9);
  expect((await snapshot()).checkedRows).toHaveLength(9);
  expect(secondId).not.toBe(firstId);
});

for(const type of ['line','scatter']){
  test(`raw grouped ${type} reorder keeps row observations with plot owners through undo and cold reopen`,
    async ({ page }, testInfo) => verifyRawGroupedXYReorder(page,testInfo,type));
}

test('typed XY series reorder keeps physical source roles and native owners through undo and cold reopen', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#welcomeGraphFileInput').setInputFiles(XY_SUMMARY_FIXTURE);
  await page.waitForFunction(() => Main.session.workspaceState.sourceDocuments.length > 0);
  await page.waitForFunction(() => !Main.session.workspaceState.prismImportOperation?.active);
  await waitForDocumentOpenComplete(page);
  const owners = await page.evaluate(() => Main.session.workspaceState.tabs.filter(tab => tab.prismBinding?.graphId)
    .map(tab => ({ id:tab.id, type:tab.type, datasetId:tab.datasetId })));
  const scatterOwner=owners.find(owner=>owner.type==='scatter');
  const lineOwner=owners.find(owner=>owner.type==='line');
  expect(scatterOwner).toBeTruthy();expect(lineOwner).toBeTruthy();
  expect(lineOwner.datasetId).toBe(scatterOwner.datasetId);
  const capture=async owner=>{
    await activate(page,owner.id,owner.type);
    return captureTypedXYOwner(page,owner.id);
  };
  const beforeScatter=await capture(scatterOwner),beforeLine=await capture(lineOwner);
  const sourceHash=createHash('sha256').update(readFileSync(XY_SUMMARY_FIXTURE)).digest('hex');
  const reader=await page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
    const schema=tab.payload.config.inputData;
    const input=Shared.summaryData.createSourceReader(schema);
    return {prefix:input.prefixColumns,span:input.roles.length,count:input.blocks.length};
  },scatterOwner.id);
  expect(reader).toEqual({prefix:1,span:3,count:2});
  const order=[1,0];
  const expectedColumns=beforeScatter.sourceColumns.slice(0,reader.prefix).concat(...order.map(index=>
    beforeScatter.sourceColumns.slice(reader.prefix+index*reader.span,reader.prefix+(index+1)*reader.span)));
  const expectedMatrix=beforeScatter.data.map(row=>[...row.slice(0,reader.prefix),...order.flatMap(index=>
    row.slice(reader.prefix+index*reader.span,reader.prefix+(index+1)*reader.span))]);
  expect(beforeScatter.data).toHaveLength(beforeLine.data.length);
  expect(beforeScatter.sourceColumns).toHaveLength(reader.prefix+reader.span*reader.count);
  await activate(page,scatterOwner.id,'scatter');
  await page.getByRole('tab',{name:'Data',exact:true}).click();
  const first=page.locator('#scatterHot .ag-header-cell[col-id="c1"]');
  const second=page.locator('#scatterHot .ag-header-cell[col-id="c4"]');
  const handle='.hot-col-drag-handle--group-anchor';
  await expect(first.locator(handle)).toBeVisible();await expect(second.locator(handle)).toBeVisible();
  await expect(page.locator('#scatterHot .ag-header-cell[col-id="c2"] .hot-col-drag-handle'))
    .toHaveClass(/hot-col-drag-handle--hidden/);
  await expect(page.locator('#scatterHot .ag-header-cell[col-id="c5"] .hot-col-drag-handle'))
    .toHaveClass(/hot-col-drag-handle--hidden/);
  await page.setViewportSize({width:1440,height:900});
  await page.locator('#scatterHot').screenshot({path:testInfo.outputPath('typed-xy-header-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.locator('#scatterHot').screenshot({path:testInfo.outputPath('typed-xy-header-narrow.png')});
  await page.setViewportSize({width:1440,height:900});
  const from=await first.locator(handle).boundingBox(),to=await second.boundingBox();
  expect(from).not.toBeNull();expect(to).not.toBeNull();
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
  await page.mouse.down();
  await page.mouse.move(to.x+to.width*0.85,to.y+to.height/2,{steps:15});
  await expect.poll(async()=> (await captureTypedXYOwner(page,scatterOwner.id)).gridColumns
    .slice(0,beforeScatter.sourceColumns.length)).toEqual(expectedColumns.map(id=>`c${id}`));
  await page.mouse.up();
  await waitForComponentOwnerReady(page,'scatter',{expectedTabId:scatterOwner.id,requireIdle:true,
    requireMountedRoot:true,requirePublished:true});
  const afterScatter=await captureTypedXYOwner(page,scatterOwner.id);
  expect(afterScatter.data).toEqual(expectedMatrix);
  expect(afterScatter.gridData).toEqual(expectedMatrix);
  expect(afterScatter.sourceColumns).toEqual(expectedColumns);
  expect(afterScatter.presentation.map(record=>[record.sourceId,record.plotObjectId,record.order]))
    .toEqual(order.map((old,index)=>[beforeScatter.presentation[old].sourceId,
      beforeScatter.presentation[old].plotObjectId,index]));
  expect(afterScatter.rendered).toEqual(beforeScatter.rendered);
  await page.locator('#scatterPlot svg').screenshot({path:testInfo.outputPath('typed-xy-reordered-graph.png')});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:testInfo.outputPath('typed-xy-reordered-narrow.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:900});
  const afterLine=await capture(lineOwner);
  expect(afterLine.data).toEqual(expectedMatrix);
  expect(afterLine.gridData).toEqual(expectedMatrix);
  expect(afterLine.sourceColumns).toEqual(expectedColumns);
  expect(afterLine.presentation.map(record=>[record.sourceId,record.plotObjectId,record.order]))
    .toEqual(order.map((old,index)=>[beforeLine.presentation[old].sourceId,
      beforeLine.presentation[old].plotObjectId,index]));
  expect(afterLine.rendered).toEqual(beforeLine.rendered);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),scatterOwner.id)).toBe(true);
  expect(await capture(scatterOwner)).toEqual(beforeScatter);
  expect(await capture(lineOwner)).toEqual(beforeLine);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),scatterOwner.id)).toBe(true);
  expect(await capture(scatterOwner)).toEqual(afterScatter);
  expect(await capture(lineOwner)).toEqual(afterLine);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'typed-xy-series-reorder'});
  await require('node:fs/promises').writeFile(testInfo.outputPath('typed-xy-reordered.graph'),
    Buffer.from(archive.base64,'base64'));
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'scatter'});
  const reopened=await page.evaluate(datasetId=>Main.session.workspaceState.tabs.filter(tab=>
    tab.datasetId===datasetId&&tab.prismBinding?.graphId).map(tab=>({id:tab.id,type:tab.type})),scatterOwner.datasetId);
  const reopenedScatter=reopened.find(owner=>owner.type==='scatter'),reopenedLine=reopened.find(owner=>owner.type==='line');
  expect(reopenedScatter).toBeTruthy();expect(reopenedLine).toBeTruthy();
  expect(await capture(reopenedScatter)).toEqual(afterScatter);
  expect(await capture(reopenedLine)).toEqual(afterLine);
  expect(createHash('sha256').update(readFileSync(XY_SUMMARY_FIXTURE)).digest('hex')).toBe(sourceHash);
});

async function captureTypedXYOwner(page,tabId){
  return page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(owner=>owner.id===id);
    const hot=Shared.hot.getOwnedTable(tab);
    const source=Main.session.linkedDatasetStore.get(tab.datasetId);
    const matrix=(tab.payload.data||[]).map(row=>row.slice());
    const rendered=tab.type==='scatter'
      ? [...document.querySelectorAll('#scatterPlot svg [data-scatter-point-interaction]')].map(node=>{
        const point=JSON.parse(node.getAttribute('data-scatter-point-interaction'));
        return {plotObjectId:String(point.plotObjectId),rowIndex:point.rowIndex??null,fill:node.getAttribute('fill'),
          cx:node.getAttribute('cx'),cy:node.getAttribute('cy')};
      }).sort((a,b)=>a.plotObjectId.localeCompare(b.plotObjectId)||(a.rowIndex??-1)-(b.rowIndex??-1))
      : [...document.querySelectorAll('#linePlot svg path[data-line-style-role="line"]')]
        .map(node=>({plotObjectId:node.getAttribute('data-line-series-plot-id'),
          sourceId:node.getAttribute('data-line-series-source-id'),stroke:node.getAttribute('stroke'),
          path:node.getAttribute('d')})).filter(item=>item.plotObjectId!=null)
        .sort((a,b)=>String(a.plotObjectId).localeCompare(String(b.plotObjectId)));
    return {type:tab.type,data:matrix,gridData:hot.getSourceData().slice(0,matrix.length)
      .map(row=>row.slice(0,matrix[0]?.length||0)),sourceColumns:source.columnIds.slice(),
      gridColumns:hot.gridApi.getColumnState().filter(column=>/^c\d+$/.test(column.colId))
        .map(column=>column.colId),presentation:tab.payload.config.prismDatasetPresentation.map(record=>({
          sourceId:record.sourceId,plotObjectId:String(record.plotObjectId),order:record.order,
          xyPresentation:record.xyPresentation,uncertaintyVisible:record.uncertaintyVisible})),rendered};
  },tabId);
}

async function verifyRawGroupedXYReorder(page,testInfo,type){
  test.setTimeout(240_000);
  const fixturePath=type==='line'?GROUPED_LINE_FIXTURE:GROUPED_SCATTER_FIXTURE;
  const originalHash=createHash('sha256').update(readFileSync(fixturePath)).digest('hex');
  const fixture=await require('../../test-support/prismObservationFixture')
    .makeGroupedObservationFixture({component:type});
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await page.locator('#welcomeGraphFileInput').setInputFiles({name:'grouped-observations.prism',
    mimeType:'application/octet-stream',buffer:fixture.buffer});
  await expect.poll(()=>page.evaluate(()=>window.Main.session.getActiveTab()?.type)).toBe(type);
  await waitForComponentOwnerReady(page,type,{requireIdle:true,requireMountedRoot:true,requirePublished:true});
  const tabId=await activeTabId(page);
  const sourceId=await page.evaluate(()=>window.Main.session.getActiveTab().datasetId);
  const snapshot=()=>page.evaluate(componentType=>{
    const tab=window.Main.session.getActiveTab();
    const component=window.Components[componentType];
    const owner=component.__testHooks.getSession(tab.id);
    const hot=owner.managers.hot;
    const payload=tab.payload;
    const records=(owner.state.prismDatasetPresentation||payload.config.prismDatasetPresentation||[])
      .map(record=>({sourceId:record.sourceId,plotObjectId:String(record.plotObjectId),order:record.order,
        observations:(record.observations||[]).map(item=>({sourceRowId:item.sourceRowId,markerRGBA:item.markerRGBA}))
          .sort((left,right)=>left.sourceRowId-right.sourceRowId)}));
    const rendered=componentType==='line'
      ? [...document.querySelectorAll('#linePlot svg path[data-line-style-role="line"]')]
        .map(node=>({plotObjectId:node.getAttribute('data-line-series-plot-id'),
          sourceId:node.getAttribute('data-line-series-source-id'),stroke:node.getAttribute('stroke'),path:node.getAttribute('d')}))
        .filter(item=>item.plotObjectId!=null)
      : [...document.querySelectorAll('#scatterPlot svg [data-scatter-point-interaction]')]
        .map(node=>{
          const point=JSON.parse(node.getAttribute('data-scatter-point-interaction'));
          return {plotObjectId:String(point.plotObjectId),rowIndex:point.rowIndex??null,
            fill:node.getAttribute('fill'),cx:node.getAttribute('cx'),cy:node.getAttribute('cy')};
        });
    rendered.sort((left,right)=>left.plotObjectId.localeCompare(right.plotObjectId)
      || (left.rowIndex??-1)-(right.rowIndex??-1));
    const matrix=(payload.data||[]).map(row=>row.slice());
    const gridRows=hot.getSourceData().slice(0,matrix.length).map(row=>row.slice(0,matrix[0]?.length||0));
    return {matrix,gridRows,records,rendered,
      columnOrder:hot.gridApi.getColumnState().filter(column=>/^c\d+$/.test(column.colId)).map(column=>column.colId),
      sourceColumnCount:tab.dataBindings?.[0]?.projection?.width??matrix[0]?.length,
      config:{tableFormat:payload.config.tableFormat,replicates:payload.config.replicates,
        xReplicates:payload.config.xReplicates,datasetIds:payload.config.prismDatasetIds,
        xyPresentation:payload.config.prismXYPresentation,uncertaintyVisible:payload.config.prismXYUncertaintyVisible}};
  },type);
  await page.getByRole('tab',{name:'Data',exact:true}).click();
  await waitForComponentOwnerReady(page,type,{expectedTabId:tabId,requireIdle:true,requireMountedRoot:true,requirePublished:true});
  const before=await snapshot();
  expect(before.config.tableFormat).toBe('grouped');
  expect(before.records).toHaveLength(fixture.plotObjectIds.length);
  expect(before.records.map(record=>record.plotObjectId)).toEqual(fixture.plotObjectIds.map(String));
  expect(before.records.map(record=>record.observations)).toHaveLength(fixture.plotObjectIds.length);
  const observationRows=before.records[0].observations.map(item=>item.sourceRowId);
  expect(observationRows).toHaveLength(fixture.rowCount);
  expect(before.records.map(record=>record.observations.map(item=>item.sourceRowId)))
    .toEqual(fixture.plotObjectIds.map(()=>observationRows));
  expect(before.records.map(record=>new Set(record.observations.map(item=>JSON.stringify(item.markerRGBA))).size))
    .toEqual(fixture.plotObjectIds.map(()=>1));
  expect(new Set(before.records.map(record=>JSON.stringify(record.observations[0].markerRGBA))).size)
    .toBeGreaterThan(1);
  expect(before.rendered.length).toBeGreaterThan(0);
  expect(before.gridRows).toEqual(before.matrix);
  const span=Number(before.config.replicates);
  const prefix=type==='line'?1:1+(before.config.xReplicates===true?span:1);
  const displayOnlyColumns=before.matrix[0].length-before.sourceColumnCount;
  expect([0,1]).toContain(displayOnlyColumns);
  const physicalPrefix=prefix-displayOnlyColumns;
  const seriesCount=fixture.plotObjectIds.length;
  expect(Number.isSafeInteger(span)&&span>0&&physicalPrefix>=1).toBe(true);
  expect(before.matrix[0]).toHaveLength(prefix+span*seriesCount);
  const seriesOrder=[1,0,...Array.from({length:seriesCount-2},(_value,index)=>index+2)];
  const expectedMatrix=before.matrix.map(row=>[...row.slice(0,prefix),...seriesOrder.flatMap(index=>
    row.slice(prefix+index*span,prefix+(index+1)*span))]);
  const dataColumns=before.columnOrder.slice(0,before.sourceColumnCount);
  const expectedColumns=dataColumns.slice(0,physicalPrefix).concat(...seriesOrder.map(index=>
    dataColumns.slice(physicalPrefix+index*span,physicalPrefix+(index+1)*span)));
  const hotSelector=`#${type}Hot`;
  const dragHandleSelector=type==='line'?'.hot-col-drag-handle--group-anchor'
    :'.hot-col-drag-handle:not(.hot-col-drag-handle--hidden)';
  const firstResponseGroup=page.locator(`${hotSelector} .ag-header-cell[col-id="${dataColumns[physicalPrefix]}"]`);
  const secondResponseGroup=page.locator(`${hotSelector} .ag-header-cell[col-id="${dataColumns[physicalPrefix+span]}"]`);
  await expect(firstResponseGroup.locator(dragHandleSelector)).toBeVisible();
  await expect(secondResponseGroup.locator(dragHandleSelector)).toBeVisible();
  await page.setViewportSize({width:1440,height:900});
  await page.locator(hotSelector).screenshot({path:testInfo.outputPath('raw-grouped-header-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.locator(hotSelector).screenshot({path:testInfo.outputPath('raw-grouped-header-narrow.png')});
  await page.setViewportSize({width:1440,height:900});
  const anchor=firstResponseGroup.locator(dragHandleSelector);
  const from=await anchor.boundingBox(),to=await secondResponseGroup.boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
  await page.mouse.down();
  await page.mouse.move(to.x+to.width*0.85,to.y+to.height/2,{steps:15});
  await expect.poll(async()=>(await snapshot()).columnOrder.slice(0,before.sourceColumnCount)).toEqual(expectedColumns);
  await page.mouse.up();
  await waitForComponentOwnerReady(page,type,{expectedTabId:tabId,requireIdle:true,requireMountedRoot:true,requirePublished:true});
  const after=await snapshot();
  expect(after.matrix).toEqual(expectedMatrix);
  expect(after.gridRows).toEqual(expectedMatrix);
  expect(after.records.map(record=>[record.sourceId,record.plotObjectId,record.order,
    record.observations.map(item=>[item.sourceRowId,item.markerRGBA])]))
    .toEqual(seriesOrder.map((oldIndex,order)=>[before.records[oldIndex].sourceId,
      before.records[oldIndex].plotObjectId,order,before.records[oldIndex].observations
        .map(item=>[item.sourceRowId,item.markerRGBA])]));
  expect(after.rendered).toEqual(before.rendered);
  await page.setViewportSize({width:1440,height:900});
  await page.screenshot({path:testInfo.outputPath('raw-reordered-desktop.png'),fullPage:true});
  await page.locator(`#${type}Plot svg`).screenshot({path:testInfo.outputPath('raw-reordered-graph.png')});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:testInfo.outputPath('raw-reordered-narrow.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:900});
  expect(await page.evaluate(id=>window.Shared.undoManager.undo({tabId:id}),tabId)).toBe(true);
  await expect.poll(snapshot).toEqual(before);
  expect(await page.evaluate(id=>window.Shared.undoManager.redo({tabId:id}),tabId)).toBe(true);
  await expect.poll(snapshot).toEqual(after);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'xy-raw-observation-reorder'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
  const reopened=await page.evaluate(({sourceDatasetId,componentType})=>window.Main.session.workspaceState.tabs
    .find(tab=>tab.datasetId===sourceDatasetId&&tab.type===componentType),{sourceDatasetId:sourceId,componentType:type});
  expect(reopened).toBeTruthy();
  await activate(page,reopened.id,type);
  await expect.poll(snapshot).toEqual(after);
  expect(createHash('sha256').update(readFileSync(fixturePath)).digest('hex')).toBe(originalHash);
}

async function importFromWelcome(page, fileName, type){
  const previous = new Set(await page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => tab.id)));
  await page.locator('#welcomeGraphFileInput').setInputFiles(path.join(FIXTURES, fileName));
  await expect.poll(() => page.evaluate(oldIds => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome && !oldIds.includes(tab.id)).map(tab => tab.type),
    [...previous]), { timeout: 60_000 }).toContain(type);
  await waitForComponentOwnerReady(page, type, { requireIdle: true, requireMountedRoot: true, requirePublished: true });
  await expect(page.locator(`#${type}Plot svg line[data-axis-control="1"][data-axis-key="y"]`)).toHaveCount(1);
  return activeTabId(page);
}

async function activate(page, id, type){
  if(await activeTabId(page) !== id){
    const label = await workspaceTabTarget(page, id);
    await label.hover();
    await label.click();
  }
  await expect.poll(() => activeTabId(page)).toBe(id);
  await waitForComponentOwnerReady(page, type, { expectedTabId: id, requireIdle: true, requireMountedRoot: true, requirePublished: true });
  await expect(page.locator(`#${type}Plot svg line[data-axis-control="1"][data-axis-key="y"]`)).toHaveCount(1);
}

async function observe(page, fixture){
  return page.evaluate(({ type, plot }) => {
    const tab = window.Main.session.getActiveTab();
    const owner = window.Components[type].__testHooks.getSession(tab.id);
    const y = owner?.state?.axisSettings?.y;
    const svg = document.querySelector(`#${plot} svg`);
    const spine = svg?.querySelector('line[data-axis-control="1"][data-axis-key="y"]');
    return {
      tabId: tab.id,
      axis: y ? {
        manual: type === 'scatter' && y.manualMin != null && y.manualMax != null
          ? [y.manualMin, y.manualMax]
          : (type === 'line' && tab.payload?.config?.yMin != null && tab.payload.config.yMin !== ''
            && tab.payload?.config?.yMax != null && tab.payload.config.yMax !== ''
            ? [Number(tab.payload.config.yMin), Number(tab.payload.config.yMax)] : null),
        hint: y.autoRangeHint ? [y.autoRangeHint.min, y.autoRangeHint.max] : null,
        tickInterval: y.tickInterval,
        tickStart: y.tickStart
      } : null,
      svg: spine ? { min: Number(spine.dataset.axisBoundMin),
        max: Number(spine.dataset.axisBoundMax),
        y1: Number(spine.getAttribute('y1')),
        y2: Number(spine.getAttribute('y2')),
        ticks: Array.from(svg.querySelectorAll('text[data-font-role="yTick"]'))
          .map(node => Number(node.textContent)).filter(Number.isFinite) } : null,
      sourceId: tab.prismBinding?.sourceId || null
    };
  }, fixture);
}

for(const fixture of CASES){
  test(`${fixture.type}: Prism XY owner projection renders, isolates two tabs, and survives .graph reopen`, async ({ page }) => {
    test.setTimeout(180_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const firstId = await importFromWelcome(page, fixture.first, fixture.type);
    const firstSource = await page.evaluate(() => window.Main.session.getActiveTab().datasetId);
    const first = await observe(page, fixture);
    expect(first.axis).toEqual(fixture.expected[0]);
    expect(first.svg).not.toBeNull();
    expect(first.svg.y1).toBeLessThan(first.svg.y2);
    expect(first.svg.min).toBeCloseTo(fixture.frames[0][0], 5);
    expect(first.svg.max).toBeCloseTo(fixture.frames[0][1], 5);
    await page.locator('#addWorkspaceTab').click();
    const secondId = await importFromWelcome(page, fixture.second, fixture.type);
    const secondSource = await page.evaluate(() => window.Main.session.getActiveTab().datasetId);
    expect(secondId).not.toBe(firstId);
    const second = await observe(page, fixture);
    expect(second.axis).toEqual(fixture.expected[1]);
    expect(second.svg).not.toBeNull();
    expect(second.svg.y1).toBeLessThan(second.svg.y2);
    // Native Prism source binding is a separate import/saveback contract.
    // This scenario certifies the component owner and actual SVG projection.
    expect(second.axis).not.toEqual(first.axis);
    expect(second.svg.min).toBeCloseTo(fixture.frames[1][0], 5);
    expect(second.svg.max).toBeCloseTo(fixture.frames[1][1], 5);

    await activate(page, firstId, fixture.type);
    const restoredFirst = await observe(page, fixture);
    expect(restoredFirst.axis).toEqual(first.axis);
    expect(restoredFirst.svg.min).toBeCloseTo(first.svg.min, 5);
    expect(restoredFirst.svg.max).toBeCloseTo(first.svg.max, 5);

    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'sg04-prism-xy-owner' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), {
      componentType: fixture.type
    });
    await expect.poll(() => page.evaluate(type => window.Main.session.workspaceState.tabs
      .filter(tab => tab.type === type).length, fixture.type), { timeout: 60_000 }).toBe(2);
    const matching = await page.evaluate(type => window.Main.session.workspaceState.tabs
      .filter(tab => tab.type === type).map(tab => ({ id: tab.id, sourceId: tab.datasetId })), fixture.type);
    for(const [index, file] of [fixture.first, fixture.second].entries()){
      const reopened = matching.find(tab => tab.sourceId === [firstSource, secondSource][index]);
      expect(reopened, `Missing reopened Prism source ${file}`).toBeTruthy();
      await activate(page, reopened.id, fixture.type);
      const snapshot = await observe(page, fixture);
      expect(snapshot.axis).toEqual(fixture.expected[index]);
      expect(snapshot.svg).not.toBeNull();
      expect(snapshot.svg.y1).toBeLessThan(snapshot.svg.y2);
      expect(snapshot.svg.min).toBeCloseTo(fixture.frames[index][0], 5);
      expect(snapshot.svg.max).toBeCloseTo(fixture.frames[index][1], 5);
    }
  });

  test(`${fixture.type}: X duration belongs to the receiving tab through restore and reopen`, async ({ page }) => {
    const { type } = fixture;
    test.setTimeout(180_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const firstId = await importFromWelcome(page, fixture.first, type);
    const getAxisConfig = () => page.evaluate(type => {
      const config = window.Components[type].getPayload().config;
      return { unit: config.xColumnFormat?.unit ?? null, min: Number(config.xMin), max: Number(config.xMax) };
    }, type);
    const format = page.getByRole('combobox', { name: 'X column type' });
    const units = page.getByRole('combobox', { name: 'X duration units' });
    const openData = () => page.getByRole('tab', { name: 'Data', exact: true }).click();
    await openData();
    await format.selectOption('duration');
    await expect(units).toHaveValue('hours');
    for(const [field, value] of [['Min', '1'], ['Max', '9']]){
      const input = page.locator(`#${type}X${field}`);
      await input.fill(value);
      await input.press('Tab');
    }
    await expect.poll(getAxisConfig).toEqual({ unit: 'hours', min: 1, max: 9 });
    const oldRuntime = await page.evaluate(({ type, firstId }) => window.Components[type].captureRuntimeState({ tabId: firstId }),
      { type, firstId });
    await units.selectOption('minutes');
    const minutes = { unit: 'minutes', min: 60, max: 540 };
    await expect.poll(getAxisConfig).toEqual(minutes);
    const table = await page.evaluate(({ type, firstId }) => {
      const hot = window.Components[type].__testHooks.getSession(firstId).managers.hot;
      const col = type === 'line' ? 0 : 1;
      const row = hot.getSourceData().findIndex((cells, index) => index > 0 && Number(cells[col]) > 0);
      return {
        hours: Number(hot.getSourceData()[row][col]),
        minutes: window.Shared.hot.getAnalysisData(hot).data[row][col]
      };
    }, { type, firstId });
    expect(table.minutes).toBeCloseTo(table.hours * 60);
    const restoredSignature = await page.evaluate(({ type, firstId, oldRuntime }) => {
      const component = window.Components[type];
      oldRuntime.stats.signature = oldRuntime.stats.contextSignature = 'old-hour-results';
      component.applyRuntimeState(oldRuntime, { tabId: firstId });
      const { state } = component.__testHooks.getSession(firstId);
      return type === 'line' ? state.statsState.signature : state.stats.contextSignature;
    }, { type, firstId, oldRuntime });
    expect(restoredSignature).not.toBe('old-hour-results');
    await expect.poll(getAxisConfig).toEqual(minutes);

    await page.locator('#addWorkspaceTab').click();
    const secondId = await importFromWelcome(page, fixture.second, type);
    await openData();
    await expect(format).toHaveValue('number');
    await format.evaluate((control, wrongOwner) => {
      control.dataset.workspaceTabId = wrongOwner;
      control.value = 'duration';
      control.dispatchEvent(new Event('change', { bubbles: true }));
      delete control.dataset.workspaceTabId;
      control.value = 'number';
    }, firstId);
    expect((await getAxisConfig()).unit).toBeNull();

    await activate(page, firstId, type);
    await openData();
    await expect(units).toHaveValue('minutes');
    await expect.poll(getAxisConfig).toEqual(minutes);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'xy-owner-duration' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    const ids = await page.evaluate(type => window.Main.session.workspaceState.tabs.filter(tab => tab.type === type)
      .map(tab => tab.id), type);
    expect(ids).toHaveLength(2);
    await activate(page, ids[0], type);
    await openData();
    await expect(units).toHaveValue('minutes');
    await expect.poll(getAxisConfig).toEqual(minutes);
    await activate(page, ids[1], type);
    await openData();
    await expect(format).toHaveValue('number');
    expect((await getAxisConfig()).unit).toBeNull();
    expect(secondId).not.toBe(firstId);
  });
}


test('native OLS trend appearance survives four Scatter owners and archive reopen', async ({ page }) => {
  const fixture = process.env.GRAPHITIX_PRISM_OLS_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_OLS_FIXTURE'), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the private four-view native OLS reference');
  test.setTimeout(240_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const owners = () => page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => tab.type === 'scatter' && !tab.isWelcome)
    .map(tab => ({ id: tab.id, sourceId: tab.datasetId })));
  await expect.poll(async () => (await owners()).length, { timeout: 60_000 }).toBe(4);
  const snapshot = () => page.evaluate(() => {
    const trend = window.Components.scatter.getPayload().config.overlayStyles.trend;
    const mark = document.querySelector('#scatterPlot svg [data-scatter-overlay="trend"]');
    return { trend, stroke: mark?.getAttribute('stroke'),
      width: Number(mark?.getAttribute('stroke-width')), opacity: Number(mark?.getAttribute('stroke-opacity')) };
  });
  const expected = new Map();
  for(const owner of await owners()){
    await activate(page, owner.id, 'scatter');
    await expect.poll(async () => (await snapshot()).stroke).toBe('#000000');
    const before = await snapshot();
    expect(before.trend).toMatchObject({ color: '#000000', transparency: 0 });
    expect(before.trend.thickness).toBeCloseTo(1.438, 6);
    expect(before.width).toBeCloseTo(1.438, 6);
    expect(before.opacity).toBe(1);
    expected.set(owner.sourceId, before);
  }
  expect(expected.size).toBe(4);
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'native-ols-trend-appearance' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'scatter' });
  expect(await owners()).toHaveLength(4);
  for(const owner of await owners()){
    await activate(page, owner.id, 'scatter');
    expect(expected.has(owner.sourceId)).toBe(true);
    await expect.poll(snapshot).toEqual(expected.get(owner.sourceId));
  }
});

test('native legend typography and manually created axis shading stay in ordinary owners', async ({ page }) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const firstId = await importFromWelcome(page, 'line-graph.prism', 'line');
  const snapshot = () => page.evaluate(() => ({
    sizes: [...document.querySelectorAll('#linePlot svg text[data-font-role="legend"]')]
      .map(node => Number.parseFloat(getComputedStyle(node).fontSize)),
    shades: [...document.querySelectorAll('#linePlot svg [data-axis-shade="y"]')]
      .map(node => ({ fill: node.getAttribute('fill'), opacity: node.getAttribute('fill-opacity') }))
  }));
  await expect.poll(async () => (await snapshot()).sizes).toEqual([16, 16, 16]);
  const native = await snapshot();
  const { COMPONENT_MATRIX, openComponentFromWelcome } = require('../helpers/workspaceDriver');
  await openComponentFromWelcome(page, COMPONENT_MATRIX.find(entry => entry.type === 'line'), { loadExample: true });
  await waitForComponentOwnerReady(page, 'line', { requireIdle: true, requireMountedRoot: true, requirePublished: true });
  const secondId = await activeTabId(page);
  const legend = page.locator('#linePlot svg text[data-font-role="legend"]').first();
  await expect(legend).toBeVisible();
  await legend.dispatchEvent('click');
  const font = page.locator('.font-controls-panel[data-open="1"] input[aria-label="Font size"]');
  await font.fill('18');
  await font.dispatchEvent('change');
  await expect.poll(async () => (await snapshot()).sizes.every(size => size === 24)).toBe(true);
  await page.keyboard.press('Escape');
  await page.locator('#linePlot svg line[data-axis-control="1"][data-axis-key="y"]').dispatchEvent('click');
  await page.getByRole('button', { name: 'Additional ticks/lines', exact: true }).click();
  await page.getByRole('button', { name: '+ Add mark', exact: true }).click();
  const row = page.locator('.axis-controls-panel__extra-row').last();
  const value = row.getByTitle('Axis value');
  await value.fill('250');
  await value.dispatchEvent('change');
  await row.getByRole('checkbox', { name: 'Line', exact: true }).uncheck();
  const shade = page.locator('.axis-controls-panel__shade-row').last();
  await shade.getByRole('checkbox', { name: 'Shade', exact: true }).check();
  const end = shade.getByRole('spinbutton', { name: 'Shade end' });
  await end.fill('300');
  await end.dispatchEvent('change');
  await expect.poll(async () => (await snapshot()).shades.length).toBe(1);
  const ordinary = await snapshot();
  await page.keyboard.press('Escape');
  const owners = () => page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome && tab.type === 'line').map(tab => ({ id: tab.id, datasetId: tab.datasetId })));
  const before = await owners();
  const firstSource = before.find(tab => tab.id === firstId).datasetId;
  const secondSource = before.find(tab => tab.id === secondId).datasetId;
  await activate(page, firstId, 'line');
  expect(await snapshot()).toEqual(native);
  await activate(page, secondId, 'line');
  expect(await snapshot()).toEqual(ordinary);
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'legend-shading-owner' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'line' });
  const reopened = await owners();
  for (const [source, expected] of [[firstSource, native], [secondSource, ordinary]]) {
    await activate(page, reopened.find(tab => tab.datasetId === source).id, 'line');
    expect(await snapshot()).toEqual(expected);
  }
});
