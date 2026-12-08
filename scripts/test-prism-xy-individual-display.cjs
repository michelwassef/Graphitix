'use strict';

// Native Prism XY presentation is owner-owned display state, independent of
// source observations and the statistical experimental-unit selection.
// Optional real Prism controls: pass the individual, mean-no-bars, and
// mean-with-bars files in that order. No private reference data is checked in.
const assert = require('node:assert/strict');
const path = require('node:path');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
require('../js/shared/dataTransforms.js');
require('../js/shared/workspaceToolbar.js');
require('../js/components/line.js');
const hooks = global.Components.line.__testHooks;
const originalDebug = console.debug;
console.debug = () => {};
const range = { xMin: 0, xMax: 5, yMin: 0, yMax: 20 };
const nativeControl = path.join(__dirname, '..', '__tests__/fixtures/prism-binary/v10/controlled/linear-replicates-individual-1715.prism');

async function buildFromNative(filename){
  let matrix = null;
  const { result, errors } = await inspectFile(filename, {
    inspectPrismOnly: false,
    componentKey: 'line',
    onRows(rows){ matrix = rows; return { count: rows.length }; }
  });
  assert.deepEqual(errors, [], `${filename}: import diagnostics`);
  assert.equal(result?.prismMeta?.component, 'line');
  assert.ok(matrix?.length > 1, `${filename}: missing imported raw matrix`);
  const meta = result.prismMeta;
  const options = {
    replicates: meta.replicatesCount,
    uncertaintyDisplay: 'source',
    prismDatasetPresentation: meta.prismDatasetPresentation,
    prismDatasetIds: result.prismSourceBinding?.viewDatasetIds
  };
  const model = hooks.build2dSeriesDataModel(matrix, options);
  assert.ok(model.ok);
  assert.equal(model.seriesWithData.length, meta.seriesCount);
  return { matrix, meta, model, options };
}

async function main(){
  // Existing Prism authored input: the graph and the statistics must agree on
  // the observation count but must not replace source rows with their means.
  const native = await buildFromNative(nativeControl);
  assert.deepEqual(native.meta.prismXYPresentation, ['individual']);
  const track = native.model.seriesWithData[0];
  assert.equal(track.individualValues, true);
  const nativeRange = { xMin: native.model.xMinRaw, xMax: native.model.xMaxRaw,
    yMin: native.model.yMinRaw, yMax: native.model.yMaxRaw };
  const displayed = hooks.projectIndividualDisplayPoints(track.points, native.meta.replicatesCount, nativeRange);
  assert.equal(displayed.filter(Boolean).length, 6);
  assert.equal(displayed.filter(Boolean).length, hooks.projectStatisticalSeries([track], 'individual')[0].points.length);
  assert.equal(displayed.filter(Boolean).every(point => point.replicates.length === 1), true);
  assert.equal(displayed.filter(Boolean).some(point => point.y !== track.points[0].y), true);

  // Missing values must leave their physical replicate slots intact, including
  // when an observation in the first replicate is missing mid-series.
  const matrix = [
    ['X', 'A Rep 1', 'A Rep 2', 'B Rep 1', 'B Rep 2'],
    [1, 2, 10, 4, 9],
    [2, '', 11, 5, 10],
    [3, 6, 12, 6, 11]
  ];
  const source = (xyPresentation, uncertaintyVisible = false, connectLines = true) => ({
    replicates: 2, uncertaintyDisplay: 'source',
    prismDatasetPresentation: ['A', 'B'].map((id, index) => ({
      index, dataSetId: id, sourceId: id, xyPresentation, uncertaintyVisible, connectLines
    })),
    prismDatasetIds: ['A', 'B']
  });
  const individual = hooks.build2dSeriesDataModel(matrix, source('individual'));
  assert.equal(individual.seriesWithData[0].individualValues, true);
  assert.deepEqual(individual.seriesWithData[0].points.map(pt => pt.replicateSlots), [[2, 10], [null, 11], [6, 12]]);
  const tracks = hooks.projectIndividualDisplayPoints(individual.seriesWithData[0].points, 2, range);
  assert.deepEqual(tracks.map(pt => pt && [pt.x, pt.y, pt.replicateIndex]), [
    [1, 2, 0], null, [3, 6, 0], null,
    [1, 10, 1], [2, 11, 1], [3, 12, 1]
  ]);
  assert.equal(individual.yMinRaw, 2);
  assert.equal(individual.yMaxRaw, 12);
  const narrow = { xMin: 0, xMax: 5, yMin: 10, yMax: 12 };
  assert.deepEqual(hooks.projectIndividualDisplayPoints(individual.seriesWithData[0].points, 2, narrow)
    .filter(Boolean).map(pt => [pt.x, pt.y]), [[1, 10], [2, 11], [3, 12]]);
  const logged = hooks.build2dSeriesDataModel([
    ['X', 'A Rep 1', 'A Rep 2'], [1, -5, 20], [2, -4, 30]
  ], { ...source('individual'), prismDatasetPresentation: source('individual').prismDatasetPresentation.slice(0,1),
    prismDatasetIds: ['A'], logY: true });
  assert.equal(logged.yMinRaw, 20);
  assert.equal(logged.yMaxRaw, 30);
  assert.equal(hooks.projectIndividualDisplayPoints(logged.seriesWithData[0].points, 2,
    {xMin:0,xMax:3,yMin:-10,yMax:50}, {logY:true}).filter(Boolean).length, 2);

  const mean = hooks.build2dSeriesDataModel(matrix, source('mean-sd', false));
  const bars = hooks.build2dSeriesDataModel(matrix, source('mean-sd', true));
  for(const model of [mean, bars]){
    assert.equal(model.seriesWithData[0].individualValues, false);
    assert.equal(model.seriesWithData[0].points.length, 3);
    assert.equal(model.seriesWithData[0].points[0].y, 6);
  }
  assert.equal(mean.seriesWithData[0].uncertaintyDisplay, 'none');
  assert.equal(bars.seriesWithData[0].uncertaintyDisplay, 'bars');
  assert.equal(bars.seriesWithData[0].points[0].lower < 6, true);
  assert.equal(individual.seriesWithData[0].uncertaintyDisplay, 'none');
  // Two independent owners and a JSON-reopened owner must be unaffected by
  // another tab's display preference, even when using the same source data.
  const reopened = hooks.build2dSeriesDataModel(matrix, JSON.parse(JSON.stringify(source('individual'))));
  assert.deepEqual(reopened.seriesWithData, individual.seriesWithData);
  const otherTab = hooks.build2dSeriesDataModel(matrix, source('mean-sd', true));
  assert.equal(otherTab.seriesWithData[0].individualValues, false);
  assert.equal(reopened.seriesWithData[0].individualValues, true);
  assert.equal(hooks.build2dSeriesDataModel(matrix, { ...source('individual'), uncertaintyDisplay:'none' })
    .seriesWithData[0].individualValues, false);

  const paths = process.argv.slice(2);
  if(paths.length !== 0 && paths.length !== 3) throw new Error('Provide all three native Prism controls, or none');
  if(paths.length){
    const fixtures = await Promise.all(paths.map(filename => buildFromNative(path.resolve(filename))));
    const [raw, withoutBars, withBars] = fixtures;
    assert.deepEqual(raw.matrix, withoutBars.matrix);
    assert.deepEqual(raw.matrix, withBars.matrix);
    assert.deepEqual(raw.meta.prismXYPresentation, ['individual', 'individual']);
    assert.deepEqual(withoutBars.meta.prismXYPresentation, ['mean-sd', 'mean-sd']);
    assert.deepEqual(withBars.meta.prismXYPresentation, ['mean-sd', 'mean-sd']);
    assert.deepEqual(withoutBars.meta.prismXYUncertaintyVisible, [false, false]);
    assert.deepEqual(withBars.meta.prismXYUncertaintyVisible, [true, true]);
    assert.equal(raw.meta.replicatesCount, 3);
    for(const entry of raw.model.seriesWithData){
      const points = hooks.projectIndividualDisplayPoints(entry.points, 3, range);
      assert.equal(points.filter(Boolean).length, 6);
      assert.equal(points.filter(Boolean).some(point => point.y !== entry.points[0].y), true);
      assert.equal(entry.individualValues, true);
    }
    assert.equal(withoutBars.model.seriesWithData.every(s => !s.individualValues && s.uncertaintyDisplay === 'none'), true);
    assert.equal(withBars.model.seriesWithData.every(s => !s.individualValues && s.uncertaintyDisplay === 'bars'), true);
    console.log('PASS all three supplied independent Prism files preserve display type and identical source data');
  }
  console.log('PASS individual XY physical replicate tracks, bounds, missing values, log filtering, average modes, owner/reopen independence');
}
main().catch(err => { console.error(err.stack || err); process.exitCode = 1; })
  .finally(() => { console.debug = originalDebug; });
