const model = require('../../js/components/boxIndexedStylesModel.js');

function indexedState() {
  return {
    fillColors: ['red', 'green', 'blue'],
    borderColors: ['darkred', 'darkgreen', 'darkblue'],
    traceShapeStyles: {
      0: { fill: 'red' },
      2: { fill: 'blue' },
      retained: { fill: 'black' }
    },
    pointStyles: { 1: { size: 6 } },
    summaryStyles: { 2: { color: 'blue' } }
  };
}

describe('Box indexed styles model', () => {
  test('creates independent native distribution presets without inheriting a zero bar border', () => {
    const records = [{ index: 0, fill: '#112233', borderColor: '#000000', bodyWidth: 0, summaryWidth: 1.5 },
      { index: 3, fill: '#445566', borderColor: '#222222', bodyWidth: 0, summaryWidth: 2 }];
    const before = JSON.parse(JSON.stringify(records));
    const presets = model.createCoupledDistributionPresets(records, { sourceType: 'bar' });
    for (const type of ['box', 'violin']) {
      expect(presets.traceShapeStylesByType[type][0]).toEqual({ fill: '#112233', borderColor: '#000000', thickness: 1.5 });
      expect(presets.summaryStylesByType[type][3]).toEqual({ color: '#222222', thickness: 2 });
    }
    presets.traceShapeStylesByType.box[0].thickness = 4;
    expect(presets.traceShapeStylesByType.violin[0].thickness).toBe(1.5);
    expect(records).toEqual(before);
  });

  test('leaves the current native distribution style intact when seeding another type', () => {
    const records = [{ index: 2, fill: '#123456', borderColor: '#000000', bodyWidth: 0, summaryWidth: 0 }];
    const presets = model.createCoupledDistributionPresets(records, { sourceType: 'box' });
    expect(presets.traceShapeStylesByType.box).toBeUndefined();
    expect(presets.traceShapeStylesByType.violin[2].thickness).toBe(1);
    expect(records[0].bodyWidth).toBe(0);
  });

  test.each(['box', 'violin'])('keeps native %s body and summary edits coupled without mutating another owner', graphType => {
    const owner = { traceShapeStyles: { 0: { fill: '#112233', borderColor: '#000000', thickness: 1 } },
      summaryStyles: { 0: { color: '#000000', thickness: 1 } } };
    const changed = model.patchDistributionStyles(owner, 'traceShapeStyles', [0],
      { borderColor: '#445566', thickness: 2 }, { graphType, borderMode: 'coupled' });
    expect(changed.summaryStyles[0]).toEqual({ color: '#445566', thickness: 2 });
    expect(owner.summaryStyles[0]).toEqual({ color: '#000000', thickness: 1 });
    const summaryEdit = model.patchDistributionStyles(changed, 'summaryStyles', [0],
      { color: '#778899', thickness: 3 }, { graphType, borderMode: 'coupled' });
    expect(summaryEdit.traceShapeStyles[0]).toEqual({ fill: '#112233', borderColor: '#778899', thickness: 3 });
    const independent = model.patchDistributionStyles(owner, 'traceShapeStyles', [0],
      { thickness: 4 }, { graphType, borderMode: 'independent' });
    expect(independent.summaryStyles[0].thickness).toBe(1);
  });

  test('couples native global edits across existing column addresses, but keeps bar errors independent', () => {
    const owner = { traceShapeStyles: { 0: { fill: 'red' }, 3: { fill: 'blue' } }, summaryStyles: {} };
    const changed = model.patchDistributionStyles(owner, 'summaryStyles', [], { color: '#123456', thickness: 2 },
      { graphType: 'box', borderMode: 'coupled', global: true });
    expect(changed.traceShapeStyles[3]).toEqual({ fill: 'blue', borderColor: '#123456', thickness: 2 });
    expect(changed.traceShapeGlobalStyle).toEqual({ borderColor: '#123456', thickness: 2 });
    const bar = model.patchDistributionStyles(owner, 'summaryStyles', [], { thickness: 3 },
      { graphType: 'bar', borderMode: 'coupled', global: true });
    expect(bar.traceShapeStyles).toEqual(owner.traceShapeStyles);
  });

  test('projects native grouped series to stable group/condition columns', () => {
    const source = [{ dataSetIndex: 0, shape: 'circle' }, { dataSetIndex: 1, shape: 'square' }];
    const projected = model.projectPrismSeries(source, { tableFormat: 'grouped', groupedReplicatesPerGroup: 3 });
    expect(projected.map(item => [item.dataSetIndex, item.groupIndex, item.shape])).toEqual([
      [0, 0, 'circle'], [1, 0, 'circle'], [2, 0, 'circle'],
      [3, 1, 'square'], [4, 1, 'square'], [5, 1, 'square']
    ]);
    expect(projected.map(item => item.sourceDataSetIndex)).toEqual([0,0,0,1,1,1]);
    expect(source).toHaveLength(2);
  });

  test.each(['interleaved', 'separated'])('migrates legacy %s trace styles once, preserving sparse conditions', groupLayout => {
    const data = [['A', '', 'B', ''], ['a', 'b', 'a', 'b'], [1, '', 2, 3]];
    const config = { tableFormat: 'grouped', groupLayout, grouped: { replicatesPerGroup: 2 },
      pointStyles: { 0: { shape: 'circle' }, 1: { shape: 'square' }, 2: { shape: 'triangle-up' } },
      colors: ['red', 'blue'] };
    const normalized = model.normalizePayloadConfig(config, data);
    expect(normalized.styleIndexing).toBe('column-v1');
    expect(normalized.pointStyles).toEqual({
      0: { shape: 'circle' }, 2: { shape: 'square' }, 3: { shape: 'triangle-up' }
    });
    expect(normalized.colors).toEqual(config.colors);
    expect(model.normalizePayloadConfig(normalized, data)).toBe(normalized);
    expect(config.styleIndexing).toBeUndefined();
  });

  test('legacy style migration respects excluded columns, rows and cells', () => {
    const normalized = model.normalizePayloadConfig({ tableFormat: 'grouped', grouped: { replicatesPerGroup: 2 },
      pointStyles: { 0: { fill: 'red' } } }, [['A', '', 'B', ''], ['a', 'b', 'a', 'b'], [1, 2, 3, 4], [5, 6, 7, 8]],
    { cols: [0], rows: [3], cells: [{ row: 2, col: 2 }, { row: 2, col: 1 }] });
    expect(normalized.pointStyles).toEqual({ 3: { fill: 'red' } });
  });

  test('legacy view order maps to the same physical group/condition address', () => {
    const data = [['A', '', 'B', ''], ['a', 'b', 'a', 'b'], [1, 2, 3, 4]];
    const config = { tableFormat: 'grouped', grouped: { replicatesPerGroup: 2 }, pointStyles: { 1: { fill: 'red' } } };
    expect(model.normalizePayloadConfig({ ...config, groupLayout: 'interleaved' }, data).pointStyles)
      .toEqual({ 2: { fill: 'red' } });
    expect(model.normalizePayloadConfig({ ...config, groupLayout: 'separated' }, data).pointStyles)
      .toEqual({ 1: { fill: 'red' } });
  });

  test('splices palette arrays and sparse style maps together without changing the source', () => {
    const before = indexedState();

    const after = model.splice(before, 1, 1, 2);

    expect(after).toEqual({
      fillColors: ['red', '', '', 'blue'],
      borderColors: ['darkred', '', '', 'darkblue'],
      traceShapeStyles: { 0: { fill: 'red' }, 3: { fill: 'blue' }, retained: { fill: 'black' } },
      pointStyles: {},
      summaryStyles: { 3: { color: 'blue' } }
    });
    expect(before).toEqual(indexedState());
  });

  test('restores a deleted slice across every indexed field', () => {
    const before = indexedState();
    const saved = model.captureSlice(before, 1, 2);
    const afterDelete = model.splice(before, 1, 2, 0);
    const afterUndo = model.restoreSlice(model.splice(afterDelete, 1, 0, 2), 1, saved);

    expect(afterUndo).toEqual(before);
    expect(afterUndo.traceShapeStyles[1]).toBeUndefined();
  });

  test('reorders arrays and indexed maps while preserving non-indexed map entries', () => {
    const before = indexedState();

    const after = model.reorder(before, [2, 0, 1]);

    expect(after.fillColors).toEqual(['blue', 'red', 'green']);
    expect(after.borderColors).toEqual(['darkblue', 'darkred', 'darkgreen']);
    expect(after.traceShapeStyles).toEqual({ 1: { fill: 'red' }, 0: { fill: 'blue' }, retained: { fill: 'black' } });
    expect(after.pointStyles).toEqual({ 2: { size: 6 } });
    expect(after.summaryStyles).toEqual({ 0: { color: 'blue' } });
  });

  test('normalizes sparse, short, and malformed inputs without mutating them', () => {
    expect(model.captureSlice(null, -2, 3)).toEqual({
      fillColors: [],
      borderColors: [],
      traceShapeStyles: {},
      pointStyles: {},
      summaryStyles: {}
    });
    expect(model.splice({ fillColors: ['only'] }, 4, -1, 1).fillColors).toEqual(['only', '', '', '', '']);
    expect(model.restoreValuesSlice({ 0: { color: 'old' } }, -4, { 0: { color: 'new' } }))
      .toEqual({ 0: { color: 'new' } });
  });

  test('moves and restores styles retained for inactive graph types with their datasets', () => {
    const before = { ...indexedState(),
      traceShapeStylesByType: { box: { 0: { fill: 'red' }, 2: { fill: 'blue' } } },
      summaryStylesByType: { strip: { 1: { color: 'green' } }, box: { 2: { color: 'blue' } } } };
    const reordered = model.reorder(before, [2, 0, 1]);
    expect(reordered.traceShapeStylesByType.box).toEqual({ 0: { fill: 'blue' }, 1: { fill: 'red' } });
    expect(reordered.summaryStylesByType.strip).toEqual({ 2: { color: 'green' } });
    const saved = model.captureSlice(before, 1, 2);
    const deleted = model.splice(before, 1, 2, 0);
    expect(model.restoreSlice(model.splice(deleted, 1, 0, 2), 1, saved)).toEqual(before);
  });
});
