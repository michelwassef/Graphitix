'use strict';

// SG04 shadow contract: exercises native-index identity and the real
// tableImport inspection path. No component state, renderer, or writer is mocked
// as if it had consumed the semantic fields.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');
const semantics = require('../js/shared/prismGraphSemantics.js');
const projection = require('../js/shared/prismSemanticProjection.js');
const { project } = require('./prism-semantic-test-fixtures.cjs');

const test = async (label, callback) => {
  await callback();
  console.log(`PASS ${label}`);
};
const fixtures = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary');

const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
async function inspect(relative, extra = {}){
  const { result, errors } = await inspectFile(path.join(fixtures, relative), extra);
  assert.deepEqual(errors, []);
  assert.ok(result);
  return result;
}
const lineFile = 'v10/controlled/line-graph-mean-reaction-time-line-red.prism';
const scatterFile = 'v10/controlled/scatter-graph.prism';

(async () => {
  const line = await inspect(lineFile);
  const scatter = await inspect(scatterFile);
  await test('real Line and Scatter imports produce identity-scoped shadow reports', () => {
    for(const [result, component] of [[line, 'line'], [scatter, 'scatter']]){
      const receipt = result.prismSemanticShadow;
      assert.equal(result.prismMeta.component, component);
      assert.equal(receipt.component, component);
      assert.equal(receipt.version, 1);
      assert.equal(receipt.mode, 'shadow-read-only');
      assert.match(receipt.sourceSha256, /^[a-f\d]{64}$/);
      assert.match(receipt.graphBinarySha256, /^[a-f\d]{64}$/);
      assert.equal(receipt.nativeGraphUid, result.prismGraphId);
      assert.equal(receipt.coverage.examined, receipt.comparisons.length);
      assert.ok(receipt.coverage.examined > 30);
      assert.equal(receipt.coverage.divergent, 0);
      assert.equal(receipt.coverage.applied, 0);
      assert.equal(receipt.coverage.rendered, 0);
      assert.equal(receipt.coverage.writable, 0);
      assert.ok(receipt.comparisons.some(row => row.legacyPath === 'axisRanges.primaryY.max'));
      assert.ok(receipt.comparisons.some(row => row.role === 'plot.identity'));
      assert.ok(receipt.comparisons.some(row => row.role === 'plot.style'));
      assert.ok(Object.isFrozen(receipt));
      assert.ok(Object.isFrozen(receipt.comparisons));
      assert.ok(Object.isFrozen(receipt.comparisons[0]));
      assert.equal(result.prismSourceBytes, undefined);
    }
    assert.equal(line.prismSemanticShadow.coverage.outOfScope, 0);
    assert.notEqual(line.prismSemanticShadow.sourceSha256, scatter.prismSemanticShadow.sourceSha256);
    assert.notEqual(line.prismSemanticShadow.graphBinarySha256,
      scatter.prismSemanticShadow.graphBinarySha256);
  });

  await test('inspect-only shadow is opt-in and never included in ordinary imports', async () => {
    const ordinaryInspect = await inspect(lineFile, { prismSemanticShadow: false });
    assert.equal(ordinaryInspect.prismSemanticShadow, undefined);
    const bytes = fs.readFileSync(path.join(fixtures, lineFile));
    const file = Object.assign(new Blob([bytes]), { name: 'line.prism' });
    let receivedRows = 0;
    const normal = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
      prismSemanticShadow: true,
      suppressPrismBatch: true,
      renameTab: false,
      onRows(rows){ receivedRows = rows.length; return { rows: rows.length }; },
      onError(error){ throw error; }
    });
    assert.ok(receivedRows > 0);
    assert.equal(normal.prismSemanticShadow, undefined);
    assert.ok(normal.prismStyle && normal.prismGraphBinary);
  });
  await test('native automatic spacing retains raw and effective evidence in the shared import style', async () => {
    const result = await inspect('v10/controlled/axis-major-spacing-stale.prism');
    assert.equal(result.prismStyle.axisRanges.primaryY.majorTickInterval, 2);
    assert.deepEqual(result.prismStyle.axisMajorTickSpacing.primaryY, {
      mode: 'automatic', observation: { tickInterval: 10, tickStart: 0 }
    });
    assert.deepEqual(result.prismGraphBinary.axisSemantics.primaryY.majorTickSpacing,
      result.prismStyle.axisMajorTickSpacing.primaryY);
    const receipt = result.prismSemanticShadow;
    const spacing = receipt.comparisons.filter(row => row.role === 'primaryY.majorTickSpacing');
    assert.equal(spacing.length, 3);
    assert.ok(spacing.every(row => row.status === 'equal'));
    assert.equal(receipt.coverage.divergent, 0);
    assert.equal(receipt.coverage.writable, 0);
  });

  await test('shadow comparison reports E1 disagreement without modifying the authoritative style', async () => {
    const { view } = await project(lineFile);
    const style = structuredClone(line.prismStyle);
    const metadata = structuredClone(line.prismMeta.prismDatasetPresentation);
    const pristine = structuredClone(style);
    const good = projection.compare({ view, graphId: view.graph.uid, component: 'line',
      legacyStyle: style, datasetPresentation: metadata });
    assert.equal(good.coverage.divergent, 0);
    style.axisRanges.primaryY.max += 1;
    const divergent = projection.compare({ view, graphId: view.graph.uid, component: 'line',
      legacyStyle: style, datasetPresentation: metadata });
    assert.equal(divergent.coverage.divergent, 1);
    const mismatch = divergent.comparisons.find(row => row.status === 'divergent');
    assert.equal(mismatch.legacyPath, 'axisRanges.primaryY.max');
    assert.equal(mismatch.expected, pristine.axisRanges.primaryY.max);
    assert.equal(mismatch.actual, style.axisRanges.primaryY.max);
    assert.equal(divergent.coverage.applied, 0);
    assert.equal(divergent.coverage.writable, 0);
    assert.equal(view.fields.find(field => field.role === 'primaryY.range').nativeStoredValue.max,
      pristine.axisRanges.primaryY.max);
  });

  await test('multiple plots of the same dataset remain distinct by native plot identity', async () => {
    const { options } = await project(lineFile);
    const old = options.sourceIndex.graphsByUidOrLocator.get(options.graph.uid);
    const copiedRefs = old.inputRefs.map((ref, index) => ({ ...ref,
      uid: index === 1 ? old.inputRefs[0].uid : ref.uid }));
    const record = { ...old, inputRefs: copiedRefs };
    const sourceIndex = { ...options.sourceIndex,
      graphsByUidOrLocator: new Map([[record.uid, record], [record.locator, record]]) };
    const view = semantics.build({ ...options, sourceIndex });
    const records = line.prismMeta.prismDatasetPresentation.map((item, index) => ({ ...item,
      sourceId: index === 1 ? record.inputRefs[0].uid : item.sourceId }));
    const style = structuredClone(line.prismStyle);
    style.seriesStyles = style.seriesStyles.map(item => item.plotObjectId === 1
      ? { ...item, dataSetId: record.inputRefs[0].uid } : item);
    const good = projection.compare({ view, graphId: view.graph.uid, component: 'line',
      legacyStyle: style, datasetPresentation: records });
    assert.equal(good.coverage.divergent, 0);
    const identity = good.comparisons.filter(row => row.role === 'plot.identity');
    assert.equal(identity.length, 3);
    assert.equal(new Set(identity.map(row => row.ownerObjectId)).size, 3);
    const duplicatePlot = records.map(item => item.plotObjectId === '1'
      ? { ...item, plotObjectId: '0' } : item);
    const failed = projection.compare({ view, graphId: view.graph.uid, component: 'line',
      legacyStyle: style, datasetPresentation: duplicatePlot });
    assert.equal(failed.coverage.missing > 0, true);
    assert.ok(failed.diagnostics.some(item => item.code === 'unresolved-plot-occurrence-projection'));
  });

  await test('verified OLS and raw 4PL keep result values outside source presentation', async () => {
    const recovered = await inspect('v10/controlled/linear-replicates-individual-1715.prism');
    const linear = recovered.prismImportViews.find(view => view.graphId === recovered.prismGraphId);
    assert.equal(linear?.prismMeta?.supported, true);
    assert.equal(linear.prismMeta.component, 'scatter');
    assert.equal(linear.prismMeta.graphTypeSource, 'verified-native-ols-source-lineage');
    const report = recovered.prismSemanticShadow;
    assert.equal(report.component, 'scatter');
    assert.ok(report.coverage.examined > 0);
    assert.equal(report.coverage.divergent, 0);
    assert.ok(report.coverage.outOfScope > 0,
      'A derived curve must remain outside the source-style projection');
    assert.equal(report.coverage.applied, 0);
    assert.equal(report.coverage.writable, 0);

    const doseResponse = await inspect('v10/matched-pzfx/testnew.prism');
    const native = doseResponse.prismImportViews.find(view => view.graphId === doseResponse.prismGraphId);
    assert.ok(native, 'Original 4PL graph UUID remains in the inventory');
    assert.equal(native.prismMeta.supported, true);
    assert.equal(native.prismMeta.graphTypeSource, 'verified-native-4pl-recomputed');
    assert.equal(doseResponse.prismNativeFitRecipe?.modelId, 'doseResponse4pl');
    assert.equal(doseResponse.prismNativeFitRecipe?.xScale, 'raw-concentration');
    assert.equal(doseResponse.prismNativeFitRecipe?.fittedPlotIds?.length, 2);
    assert.equal(doseResponse.prismSemanticShadow.coverage.applied, 0);
    assert.equal(doseResponse.prismSemanticShadow.coverage.writable, 0);
    const { view } = await project(lineFile);
    const reduced = line.prismMeta.prismDatasetPresentation.slice(0, 1);
    const missing = projection.compare({ view, graphId: view.graph.uid,
      component: 'line', legacyStyle: line.prismStyle,
      datasetPresentation: reduced,
      viewDatasetIds: line.prismMeta.prismDatasetPresentation.map(record => record.sourceId) });
    assert.ok(missing.coverage.missing > 0,
      'An omitted plot within the selected data view must still be flagged');
  });

  await test('concurrent same-component inspections do not share mutable semantic reports', async () => {
    const firstFile = 'v10/controlled/line-graph-mean-reaction-time-line-red.prism';
    const secondFile = 'v10/controlled/line-graph.prism';
    const [first, second] = await Promise.all([inspect(firstFile), inspect(secondFile)]);
    assert.equal(first.prismMeta.component, 'line');
    assert.equal(second.prismMeta.component, 'line');
    assert.notEqual(first.prismSemanticShadow.sourceSha256,
      second.prismSemanticShadow.sourceSha256);
    assert.notEqual(first.prismSemanticShadow.graphBinarySha256,
      second.prismSemanticShadow.graphBinarySha256);
    assert.ok(Object.isFrozen(first.prismSemanticShadow));
    assert.ok(Object.isFrozen(second.prismSemanticShadow));
    const firstSnapshot = JSON.stringify(first.prismSemanticShadow);
    assert.throws(() => { first.prismSemanticShadow.comparisons.pop(); }, TypeError);
    assert.equal(JSON.stringify(first.prismSemanticShadow), firstSnapshot);
  });

  await test('invalid selected-dataset scope cannot conceal missing plots', async () => {
    const { view } = await project(lineFile);
    for(const scope of [[], ['', ''], ['same', 'same'], ['same', null], 'invalid']){
      assert.throws(() => projection.compare({ view, graphId: view.graph.uid,
        component: 'line', legacyStyle: line.prismStyle,
        datasetPresentation: line.prismMeta.prismDatasetPresentation,
        viewDatasetIds: scope }), /nonempty unique list/);
    }
  });

  await test('invalid source identity and unsupported families fail closed', async () => {
    const {view} = await project(lineFile);
    assert.throws(() => projection.compare({ view, graphId: 'foreign-graph',
      component: 'line', legacyStyle: line.prismStyle }), /identity mismatch/);
    const pie = await inspect('v10/controlled/pie-outer-border-1pt.prism');
    assert.equal(pie.prismSemanticShadow.status, 'unsupported-family');
    assert.equal(pie.prismSemanticShadow.coverage.examined, 0);
    assert.equal(pie.prismSemanticShadow.coverage.applied, 0);
  });

  await test('conflicted PCFF provenance never becomes a fully verified shadow field', async () => {
    const { options } = await project(lineFile);
    const source = options.binaryInfo.fieldOrigins.axes.x.range.min;
    assert.ok(source.mirror);
    const changed = structuredClone(options.binaryInfo);
    changed.fieldOrigins.axes.x.range.min.mirror.observedValue += 1;
    const view = semantics.build({...options, binaryInfo:changed});
    const report = projection.compare({ view, graphId:view.graph.uid, component:'line',
      legacyStyle:line.prismStyle,
      datasetPresentation:line.prismMeta.prismDatasetPresentation });
    assert.ok(report.comparisons.some(row => row.role === 'x.range'
      && row.property === 'min' && row.status === 'unverified'));
    assert.equal(report.coverage.applied, 0);
    assert.equal(report.coverage.rendered, 0);
  });

  await test('ordinary XY error-bar width requires complete concordant visible plot styles', () => {
    const visible = id => ({ plotObjectId: id, xyUncertaintyVisible: true });
    const hidden = id => ({ plotObjectId: id, xyUncertaintyVisible: false });
    const series = (id, cssPixels) => ({ plotObjectId: id, errorBarThickness: { cssPixels } });
    const width = (seriesPlotTypes, seriesStyles) => projection.projectXYErrorBarWidth({ seriesPlotTypes, seriesStyles });
    assert.equal(width([visible(7), visible(3)], [series(3, 1.0785), series(7, 1.0785)]), '1.0785');
    assert.equal(width([visible(7), hidden(3)], [series(3, 4), series(7, 1.0785)]), '1.0785');
    assert.equal(width([visible(7)], [series(7, 0)]), '0');
    assert.equal(width([visible(7), visible(3)], [series(3, 4), series(7, 1)]), null);
    assert.equal(width([visible(7), visible(3)], [series(7, 1)]), null);
    assert.equal(width([visible(7)], [series(7, 1), series(7, 1)]), null);
    assert.equal(width([visible(7)], [series(7, null)]), null);
    assert.equal(width([visible(7)], [series(7, 11)]), null);
    assert.equal(width([hidden(7)], [series(7, 1)]), null);
    assert.equal(width([visible(7), { plotObjectId: 3 }], [series(7, 1)]), null);
  });

  await test('shadow report contains no observations, archive members or native payload bytes', () => {
    const shadow = JSON.stringify(line.prismSemanticShadow);
    assert.ok(shadow.length < 100000);
    assert.ok(!shadow.includes('importedRows'));
    assert.ok(!shadow.includes('sourceBytes'));
    assert.ok(!shadow.includes('sourceCellMap'));
    assert.ok(!shadow.includes('data.csv'));
  });
})().catch(error => { console.error(error); process.exitCode = 1; });
