'use strict';

const assert = require('node:assert/strict');
const semantics = require('../js/shared/prismGraphSemantics.js');
const { project } = require('./prism-semantic-test-fixtures.cjs');
const { relationAtlas } = require('./audit-prism-semantic-graph.cjs');

async function test(name, run){
  await run();
  console.log(`PASS ${name}`);
}
const assigned = (view, role) => view.objects.filter(object => object.semanticRole === role);
const edges = (view, relation) => view.edges.filter(edge => edge.relation === relation);

(async()=>{
  const box = await project('v10/controlled/individual-baseline-boxplot-1px-border.prism');
  const line = await project('v10/controlled/line-graph-mean-reaction-time-line-red.prism');
  const pie = await project('v10/controlled/pie-outer-border-1pt.prism');
  const donut = await project('v10/parts-of-whole/donut.prism');
  const strip = await project('v10/linked/one-table-2-box.prism');
  const families = [box, line, pie, strip];

  await test('SG02 joins native plot records, frames and text owners across four graph families', () => {
    assert.deepEqual(families.map(({view}) => view.family.value), ['box','series','pie','strip']);
    for(const { view, options } of families){
      assert.equal(semantics.validate(view).ok, true);
      assert.equal(assigned(view, 'graph-frame').length, 1);
      assert.equal(edges(view, 'defines-plot-frame').length, 1);
      assert.equal(assigned(view, 'graph-title').length, 1);
      assert.equal(edges(view, 'titles-graph').length, 1);
      assert.ok(assigned(view, 'plot-drawing').length > 0);
      assert.equal(assigned(view, 'plot-drawing').length, edges(view, 'renders-plot').length);
      assert.ok(view.objects.every(object => object.nativeRole !== 'drawing'
        || object.semanticRole == null || object.semanticRoleEvidence.length > 0));
      assert.ok(view.edges.filter(edge => edge.relation === 'renders-plot')
        .every(edge => view.objects.some(item => item.id === edge.to && item.nativeRole === 'plot')));
      assert.deepEqual(semantics.projectableFields(view), []);
      assert.equal(view.coverage.nativeWriteEnabled, false);
      const rebuilt = semantics.build(options);
      assert.deepEqual(view, rebuilt);
    }
  });
  await test('axis style ownership uses explicit native 0x002A references across families', () => {
    for(const {view, options} of families){
      const owners = options.binaryInfo.axisStyleOwners;
      assert.equal(owners.length, 2);
      assert.deepEqual(owners.map(item => item.axis), ['x', 'primaryY']);
      assert.equal(edges(view, 'styles-axis').length, 2);
      for(const item of owners){
        const source = view.objects.find(object =>
          object.sourceAnchor?.recordOffset === item.drawingRecordOffset);
        assert.equal(source.semanticRole, 'axis-style-drawing');
        const relation = edges(view, 'styles-axis').find(edge => edge.from === source.id);
        assert.ok(relation);
        assert.equal(view.objects.find(object => object.id === relation.to).nativeRole, 'axis');
      }
      assert.ok(!view.edges.some(edge => edge.relation === 'draws-axis'));
    }
    const {options} = line;
    const source = options.binaryInfo.axisStyleOwners[0];
    const firstPlot = options.binaryInfo.graphObjectTree.find(item => item.embeddedPlots.length);
    const modified = options.binaryInfo.axisStyleOwners.map(item => item === source
      ? {...item, drawingRecordOffset: firstPlot.recordOffset} : item);
    const invalid = semantics.build({...options,
      binaryInfo: {...options.binaryInfo, axisStyleOwners: modified}});
    const drawing = invalid.objects.find(object =>
      object.sourceAnchor?.recordOffset === firstPlot.recordOffset);
    assert.equal(drawing.semanticRole, null);
    assert.ok(invalid.diagnostics.some(item => item.code === 'conflicting-drawing-role'));
    assert.ok(!invalid.edges.some(edge => edge.from === drawing.id &&
      ['styles-axis', 'renders-plot'].includes(edge.relation)));
  });
  await test('native embedded plot identity, not order or labels, binds drawing objects', () => {
    const info = line.options.binaryInfo;
    const embedded = info.graphObjectTree.filter(item => item.embeddedPlots.length);
    assert.equal(embedded.length, 3);
    assert.ok(embedded.every(item => item.kindCode === 9 && item.embeddedPlots.length === 1));
    assert.equal(edges(line.view, 'renders-plot').length, 3);
    const [first, second] = embedded;
    const swapped = info.graphObjectTree.map(item => {
      if(item === first) return { ...item, embeddedPlots: second.embeddedPlots };
      if(item === second) return { ...item, embeddedPlots: first.embeddedPlots };
      return item;
    });
    const changed = semantics.build({ ...line.options,
      binaryInfo: { ...info, graphObjectTree: swapped } });
    // Reordering the native drawing/plot associations must change the links,
    // not silently reuse their former positional targets.
    assert.equal(edges(changed, 'renders-plot').length, 3);
    const originalLinks = new Map(edges(line.view, 'renders-plot').map(edge => [edge.from, edge.to]));
    const changedLinks = new Map(edges(changed, 'renders-plot').map(edge => [edge.from, edge.to]));
    const firstId = line.view.objects.find(item => item.sourceAnchor?.recordOffset === first.recordOffset).id;
    const secondId = line.view.objects.find(item => item.sourceAnchor?.recordOffset === second.recordOffset).id;
    assert.equal(changedLinks.get(firstId), originalLinks.get(secondId));
    assert.equal(changedLinks.get(secondId), originalLinks.get(firstId));
    assert.equal(semantics.validate(changed).ok, true);
    const stylesChanged = info.seriesStyles.map(style => style.plotObjectId === first.embeddedPlots[0].nativePlotObjectId
      ? { ...style, dataSetIndex: 999 } : style);
    const conflict = semantics.build({ ...line.options,
      binaryInfo: { ...info, seriesStyles: stylesChanged } });
    assert.ok(conflict.diagnostics.some(item => item.code === 'conflicting-embedded-plot-style-index'));
    assert.equal(edges(conflict, 'renders-plot').length, 2);
  });
  await test('two plots of one source dataset stay distinct at the drawing layer', () => {
    const original = line.options.sourceIndex.graphsByUidOrLocator.get(line.options.graph.uid);
    const refs = original.inputRefs.map((ref, index) => ({ ...ref,
      uid: index === 1 ? original.inputRefs[0].uid : ref.uid }));
    const record = { ...original, inputRefs: refs };
    const index = { ...line.options.sourceIndex,
      graphsByUidOrLocator: new Map([[record.uid, record], [record.locator, record]]) };
    const view = semantics.build({ ...line.options, sourceIndex: index });
    const plots = view.objects.filter(item => item.nativeRole === 'plot');
    assert.equal(plots[0].linkedDatasetUid, plots[1].linkedDatasetUid);
    assert.notEqual(plots[0].id, plots[1].id);
    assert.equal(edges(view, 'renders-plot').length, 3);
    const datasetRefs = edges(view, 'plots-dataset');
    assert.equal(datasetRefs[0].to, datasetRefs[1].to);
    assert.notEqual(datasetRefs[0].from, datasetRefs[1].from);
  });
  await test('duplicate embedded IDs are not silently bound to a source plot', () => {
    const info = line.options.binaryInfo;
    const embedded = info.graphObjectTree.filter(item => item.embeddedPlots.length);
    const changed = info.graphObjectTree.map(item => item === embedded[1]
      ? { ...item, embeddedPlots: embedded[0].embeddedPlots }
      : item);
    const view = semantics.build({ ...line.options, binaryInfo: { ...info, graphObjectTree: changed } });
    assert.ok(view.diagnostics.some(item => item.code === 'unresolved-embedded-plot-identity'));
    assert.equal(edges(view, 'renders-plot').length, 1);
  });
  await test('native text sections are associated through their actual drawing parent', () => {
    const info = line.options.binaryInfo;
    const title = info.textObjects.find(item => item.role === 'title');
    assert.ok(Number.isSafeInteger(title.ownerDrawingRecordOffset));
    assert.ok(info.graphObjectTree.some(item => item.recordOffset === title.ownerDrawingRecordOffset));
    assert.equal(edges(line.view, 'titles-graph').length, 1);
    assert.equal(edges(line.view, 'titles-axis').length, 3);
    const modified = info.textObjects.map(item => item === title
      ? { ...item, ownerDrawingRecordOffset: 9_000_000 } : item);
    const view = semantics.build({ ...line.options, binaryInfo: { ...info, textObjects: modified } });
    assert.equal(edges(view, 'titles-graph').length, 0);
    assert.ok(view.diagnostics.some(item => item.code === 'unknown-native-text-owner'));
  });
  await test('conflicting native roles fail closed without publishing either association', () => {
    const info = line.options.binaryInfo;
    const plot = info.graphObjectTree.find(item => item.embeddedPlots.length);
    const title = info.textObjects.find(item => item.role === 'title');
    const modified = info.textObjects.map(item => item === title
      ? { ...item, ownerDrawingRecordOffset: plot.recordOffset } : item);
    const view = semantics.build({ ...line.options, binaryInfo: { ...info, textObjects: modified } });
    const drawing = view.objects.find(item => item.sourceAnchor?.recordOffset === plot.recordOffset);
    assert.equal(drawing.semanticRole, null);
    assert.ok(view.diagnostics.some(item => item.code === 'conflicting-drawing-role'));
    assert.ok(!edges(view, 'renders-plot').some(edge => edge.from === drawing.id));
    assert.ok(!edges(view, 'titles-graph').some(edge => edge.from === drawing.id));
  });
  await test('legend links use direct 0x002F references; unverified 6-byte profiles stay opaque', () => {
    const info = line.options.binaryInfo;
    const legend = info.graphObjectTree.filter(item => item.kindCode === 12);
    assert.ok(legend.every(item => item.nativeReferences.some(ref => ref.size === 2)));
    assert.equal(edges(line.view, 'labels-plot').length, 3);
    assert.ok(pie.options.binaryInfo.graphObjectTree.some(item => item.kindCode === 12
      && item.nativeReferences.some(ref => ref.size === 6)));
    assert.ok(pie.view.diagnostics.some(item => item.code === 'unsupported-legend-reference-profile'));
    assert.equal(edges(pie.view, 'labels-plot').length, 0);
    assert.ok(donut.options.binaryInfo.graphObjectTree.some(item => item.kindCode === 12
      && item.nativeReferences.some(ref => ref.size === 2)));
    assert.ok(donut.view.diagnostics.some(item => item.code === 'unsupported-legend-reference-profile'));
    assert.equal(edges(donut.view, 'labels-plot').length, 0);
    const cartesian = info.graphObjectTree.map(item => item === legend[0]
      ? { ...item, nativeReferences: [{ recordOffset: 777, size: 6, words: [0, 0, 0] }] }
      : item);
    const cartesianView = semantics.build({ ...line.options, binaryInfo: { ...info, graphObjectTree: cartesian } });
    assert.equal(edges(cartesianView, 'labels-plot').length, 3);
    const modified = info.graphObjectTree.map(item => item === legend[0]
      ? { ...item, nativeReferences: [{ recordOffset: 777, size: 2, targetNativeObjectId: 65000 }] }
      : item);
    const view = semantics.build({ ...line.options, binaryInfo: { ...info, graphObjectTree: modified } });
    assert.equal(edges(view, 'labels-plot').length, 2);
    assert.ok(view.diagnostics.some(item => item.code === 'unresolved-native-legend-target'));
  });
  await test('unknown geometry cannot be promoted to a verified frame', () => {
    const info = box.options.binaryInfo;
    const frame = info.graphObjectTree.find(item => item.kindCode === 10);
    const modified = info.graphObjectTree.map(item => item === frame
      ? { ...item, mirror: { ...item.mirror, coordinateMatch: false } } : item);
    const view = semantics.build({ ...box.options, binaryInfo: { ...info, graphObjectTree: modified } });
    assert.equal(edges(view, 'defines-plot-frame').length, 0);
    assert.ok(view.diagnostics.some(item => item.code === 'ambiguous-native-graph-frame'));
  });
  await test('independent structural relations do not leak source observations or mutable state', () => {
    const view = line.view;
    assert.ok(Object.isFrozen(view.objects) && Object.isFrozen(view.edges));
    assert.throws(() => { view.objects[0].nativeRole = 'plot'; }, TypeError);
    assert.throws(() => { view.edges[0].relation = 'labels-plot'; }, TypeError);
    assert.equal(JSON.stringify(view).includes('rawPayload'), false);
    const altered = JSON.parse(JSON.stringify(view));
    const relation = altered.edges.find(edge => edge.relation === 'renders-plot');
    relation.to = altered.graph.id;
    assert.ok(semantics.validate(altered).diagnostics.includes('unproven-semantic-relationship'));
  });
  await test('relation-atlas export is reproducible and carries explicit E1-only coverage', () => {
    const sample = { fileCount: 4, nativeGraphSections: 4, uniqueGraphBinaries: 4,
      semanticallyIndexed: 4, families: { box: 1, series: 1, pie: 1, strip: 1 },
      semanticRoles: { 'plot-drawing': 9 }, semanticRelations: { 'renders-plot': 9 },
      roleCoverageByFamily: {} };
    const atlas = relationAtlas(sample);
    assert.equal(atlas.evidenceLevel, 'E1/native-structural-source-cross-reference-only');
    assert.deepEqual(relationAtlas(sample), atlas);
    assert.equal(JSON.stringify(atlas).includes('rawPayload'), false);
    assert.ok(atlas.limitations.some(item => item.includes('PZFX')));
  });
  console.log('PASS SG02 native graph relationship contracts');
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
