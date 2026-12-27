'use strict';

const assert = require('node:assert/strict');
require('../../js/shared/stats.js');
const summary = require('../../js/shared/summaryData.js');

const descriptor = (center = 'mean', uncertainty = 'sd', sampleSize = true) => ({
  version: 1, kind: 'summary', center, uncertainty, sampleSize
});
const read = (values, schema = descriptor()) => summary.createReader(schema).readRecord([values], 0, 0);
const close = (actual, expected, tolerance = 1e-12) => {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `Expected ${actual} to equal ${expected} within relative tolerance ${tolerance}`);
};

test('ordinary grouped XY header plans are shared, idempotent and preserve authored anchors',()=>{
  const api=summary.rawXYGroupedHeaders;
  const line=api.fromLabels('line','Hours',['Series 1','Dose title','Ezh2 -/-'],2);
  assert.deepEqual(line,['Hours','Group 1 title','','Dose title','','Ezh2 -/-','']);
  const legacy=['Hours','Series 1 Rep 1','Series 1 Rep 2','Dose title Rep 1','Dose title Rep 2','Ezh2 -/- Rep 1','Ezh2 -/- Rep 2'];
  assert.deepEqual(api.plan(legacy,{component:'line',replicates:2,seriesCount:3}).header,line);
  assert.deepEqual(api.plan(line,{component:'line',replicates:2,seriesCount:3}).changes,[]);
  const authored=api.fromLabels('line','Hours',['Dose Rep 1'],2);
  assert.deepEqual(authored,['Hours','Dose Rep 1','']);
  assert.deepEqual(api.plan(authored,{component:'line',replicates:2,seriesCount:1}).changes,[]);
  const scatter=api.fromLabels('scatter','X',['Group 1','Dose title'],2);
  assert.deepEqual(scatter,['Labels','X title','Group 1 title','','Dose title','']);
  const planned=api.plan(scatter,{component:'scatter',replicates:2,seriesCount:2});
  assert.deepEqual(planned.changes,[]);
  assert.deepEqual(planned.labels,['Group 1','Dose']);
  const xReplicates=api.plan(['','X','X Rep 2','Group 1','Rep 2'],
    {component:'scatter',replicates:2,xReplicateCount:2,seriesCount:1});
  assert.deepEqual(xReplicates.header,['Labels','X title','','Group 1 title','']);
  assert.equal(new Set(xReplicates.changes.map(change=>change[1])).size,xReplicates.changes.length);
});

test('entered XY uncertainty preserves the metric across hiding, showing, and switching geometry',()=>{
  const format=descriptor();
  const prior={uncertaintyDisplay:'bars',summaryDisplay:{metric:'sem',confidenceLevel:0.95}};
  const hidden=summary.planXYEnteredUncertaintySettings(prior,{uncertaintyDisplay:'none'},format);
  assert.deepEqual(hidden.summaryDisplay,prior.summaryDisplay);
  const band=summary.planXYEnteredUncertaintySettings(hidden,{uncertaintyDisplay:'band'},format);
  assert.equal(band.summaryDisplay.metric,'sem');
  const legacy={uncertaintyDisplay:'bars',summaryDisplay:{metric:'none',confidenceLevel:0.95}};
  const reenabled=summary.planXYEnteredUncertaintySettings(legacy,{uncertaintyDisplay:'bars'},format);
  assert.equal(reenabled.summaryDisplay.metric,'entered');
  assert.equal(prior.uncertaintyDisplay,'bars');
});

test('shared raw moments, SD/SEM/CI/range and zero variance use actual valid observations',()=>{
  const values=[100000001,100000002,100000003];
  const sd=summary.resolveRawUncertainty(values,'sd');
  assert.equal(sd.stdev,1); assert.equal(sd.center,100000002);
  const sem=summary.resolveRawUncertainty(values,'sem');
  close(sem.upper,100000002+1/Math.sqrt(3));
  assert.deepEqual([sd.lower,sd.upper],[100000001,100000003]);
  assert.deepEqual([summary.resolveRawUncertainty(values,'range').lower,summary.resolveRawUncertainty(values,'range').upper],[100000001,100000003]);
  const ci=summary.resolveRawUncertainty([1,2,3],'ci');
  close(ci.upper,2+4.302652729911275/Math.sqrt(3),1e-8);
  assert.equal(summary.resolveRawUncertainty([1],'sem').status,'unavailable');
  assert.deepEqual([summary.resolveRawUncertainty([2,2],'sd').lower,summary.resolveRawUncertainty([2,2],'sd').upper],[2,2]);
  assert.equal(summary.resolveRawUncertainty([1,2,3],'none').status,'hidden');
});

test('only an absent descriptor means raw; malformed and unknown summary formats fail closed', () => {
  assert.equal(summary.describeFormat(undefined), null);
  for(const invalid of [null, {}, { ...descriptor(), version: 2 }, { ...descriptor(), sampleSize: 1 },
    { ...descriptor(), layout: 'xy' }, { ...descriptor(), center: ['mean'] },
    descriptor('median', 'sem'), descriptor('mean', 'cv'), descriptor('constructor', 'sd')]){
    assert.throws(() => summary.describeFormat(invalid), TypeError);
  }
  assert.throws(() => summary.createReader(undefined), TypeError);
  const original = descriptor();
  const schema = summary.describeFormat(original);
  original.uncertainty = 'sem';
  assert.equal(schema.uncertainty, 'sd');
  assert.ok(Object.isFrozen(schema));
  assert.deepEqual(summary.describeFormat(JSON.parse(JSON.stringify(schema))), schema);
});

test('role blocks are independent of table layout and cannot be split or shifted', () => {
  const reader = summary.createReader(descriptor());
  assert.deepEqual(reader.roles.map(role => role.label), ['Mean', 'SD', 'N']);
  assert.deepEqual(reader.blockStarts(6), [0, 3]);
  assert.deepEqual(reader.blockStarts(7, 1), [1, 4]); // XY shared X
  assert.deepEqual(reader.blockStarts(8, 2), [2, 5]); // optional label + X
  assert.deepEqual(reader.blockStarts(0), []);
  for(const [width, prefix] of [[7, 0], [6, 1], [2, 3], [7, -1], [NaN, 0], [1.5, 0]]){
    assert.throws(() => reader.blockStarts(width, prefix), RangeError);
  }
  assert.deepEqual(summary.createReader(descriptor('median', 'limits', false)).roles.map(role => role.label),
    ['Median', 'Lower limit', 'Upper limit']);
  assert.deepEqual(summary.createReader(descriptor('median', 'se-median', false)).roles.map(role => role.label),
    ['Median', 'SE of median']);
});

test('numeric parsing preserves zero, missingness and invalid facts without rewriting cells', () => {
  const matrix = Object.freeze([Object.freeze(['1.2e1', '0', '6.0', '  ', -3, '2.5', -5, 'NaN', 0])]);
  const reader = summary.createReader(descriptor());
  const first = reader.readRecord(matrix, 0, 0);
  assert.deepEqual(first.cells, { center: { row: 0, column: 0, status: 'valid', value: 12 },
    error: { row: 0, column: 1, status: 'valid', value: 0 }, n: { row: 0, column: 2, status: 'valid', value: 6 } });
  const second = reader.readRecord(matrix, 0, 3);
  assert.equal(second.cells.center.status, 'missing');
  assert.equal(second.cells.error.reason, 'negative-uncertainty');
  assert.equal(second.cells.n.reason, 'invalid-sample-size');
  const third = reader.readRecord(matrix, 0, 6);
  assert.equal(third.cells.center.value, -5);
  assert.equal(third.cells.error.status, 'invalid');
  assert.equal(third.cells.n.status, 'invalid');
  assert.equal(matrix[0][4], -3);
  for(const raw of [true, false, [], {}, Infinity, NaN, '0x10', '1,2', '1e309']){
    assert.equal(read([raw, 1, 5]).cells.center.status, 'invalid');
  }
  for(const raw of [0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1, '9007199254740991.1', '1.00000000000000001', '90071992547409911e-1']){
    assert.equal(read([1, 1, raw]).cells.n.status, 'invalid');
  }
  for(const [raw, expected] of [['1e6', 1e6], ['.1e1', 1], ['6.000', 6], ['2.50e2', 250], ['+20e-1', 2]]){
    assert.equal(read([1, 1, raw]).cells.n.value, expected);
  }
  assert.equal(read([1, 1, Number.MAX_SAFE_INTEGER]).cells.n.value, Number.MAX_SAFE_INTEGER);
});

test('missing and excluded roles have distinct statuses and never shift later columns', () => {
  const matrix = [[10, 2, 4, 20, 3, 9], [11]];
  const reader = summary.createReader(descriptor());
  const excluded = reader.readRecord(matrix, 0, 0, (row, col) => row === 0 && col === 1);
  assert.equal(excluded.cells.error.status, 'excluded');
  assert.equal(summary.resolveUncertainty(excluded).center, 10);
  assert.equal(summary.resolveUncertainty(excluded).status, 'unavailable');
  assert.equal(summary.meanMoments(excluded), null);
  assert.equal(reader.readRecord(matrix, 0, 3).cells.center.value, 20);
  assert.equal(reader.readRecord(matrix, 1, 0).cells.n.status, 'missing');
  const noCenter = reader.readRecord(matrix, 0, 0, (_, col) => col === 0);
  assert.equal(summary.resolveUncertainty(noCenter).center, null);
  assert.equal(summary.meanMoments(noCenter), null);
  const noN = reader.readRecord(matrix, 0, 0, (_, col) => col === 2);
  assert.equal(summary.resolveUncertainty(noN).status, 'valid');
  assert.equal(summary.resolveUncertainty(noN, 'sem').status, 'unavailable');
  assert.throws(() => reader.readRecord(matrix, 2, 0), RangeError);
});

test('entered SD and SEM remain available without N, but conversions require N >= 2', () => {
  for(const n of [undefined, '', 1, -1, 'NaN']){
    const record = read([10, 2, n]);
    assert.deepEqual(summary.resolveUncertainty(record), { center: 10, lower: 8, upper: 12,
      metric: 'sd', status: 'valid', provenance: 'entered' });
    assert.equal(summary.resolveUncertainty(record, 'sem').status, 'unavailable');
    assert.equal(summary.meanMoments(record), null);
  }
  const noN = read([10, 2], descriptor('mean', 'sem', false));
  assert.equal(summary.resolveUncertainty(noN).upper, 12);
  assert.equal(summary.resolveUncertainty(noN, 'sd').status, 'unavailable');
  assert.equal(summary.resolveUncertainty(noN, 'none').status, 'hidden');
  assert.equal(summary.resolveUncertainty(noN, 'ci').status, 'unavailable');
});

test('equivalent entered SD and SEM produce the same moments and converted intervals', () => {
  const observations = [8, 9, 10, 11, 12];
  const mean = 10, n = observations.length, M2 = 10;
  const sd = Math.sqrt(M2 / (n - 1)), sem = sd / Math.sqrt(n);
  const sdRecord = read([mean, sd, n]);
  const semRecord = read([mean, sem, n], descriptor('mean', 'sem'));
  for(const record of [sdRecord, semRecord]){
    const moments = summary.meanMoments(record);
    assert.equal(moments.mean, mean);
    assert.equal(moments.n, n);
    close(moments.M2, M2);
    close(summary.resolveUncertainty(record, 'sd').upper, mean + sd);
    close(summary.resolveUncertainty(record, 'sem').lower, mean - sem);
  }
  assert.equal(summary.resolveUncertainty(sdRecord, 'sem').provenance, 'converted');
  assert.equal(summary.resolveUncertainty(semRecord, 'sem').provenance, 'entered');
  assert.deepEqual(summary.meanMoments(read([0, 0, 5])), { mean: 0, n: 5, M2: 0 });
});

test('median and generic estimates never acquire mean-based uncertainty or sufficient moments', () => {
  for(const [center, uncertainty] of [['median', 'sd'], ['median', 'se-median'], ['estimate', 'sd'], ['estimate', 'se']]){
    const record = read([10, 2, 6], descriptor(center, uncertainty));
    assert.equal(summary.resolveUncertainty(record).status, 'valid');
    assert.equal(summary.resolveUncertainty(record, 'sd').status, 'unavailable');
    assert.equal(summary.resolveUncertainty(record, 'sem').status, 'unavailable');
    assert.equal(summary.meanMoments(record), null);
  }
});

test('entered absolute limits are endpoints, never offsets or implicit confidence intervals', () => {
  const schema = descriptor('median', 'limits', false);
  const record = read([-5, -12, 1], schema);
  assert.deepEqual(summary.resolveUncertainty(record), { center: -5, lower: -12, upper: 1,
    metric: 'limits', status: 'valid', provenance: 'entered' });
  for(const values of [[5, 6, 9], [5, 1, 4], [5, 8, 2], [5, 0, ''], [5, NaN, 10]]){
    const interval = summary.resolveUncertainty(read(values, schema));
    assert.equal(interval.center, 5);
    assert.equal(interval.status, 'unavailable');
    assert.equal(interval.lower, null);
  }
  assert.equal(summary.resolveUncertainty(read([0, 0, 0], schema)).status, 'valid');
  assert.equal(summary.meanMoments(record), null);
});

test('unrepresentable numeric results fail closed instead of fabricating zero or infinite uncertainty', () => {
  assert.equal(summary.resolveUncertainty(read([Number.MAX_VALUE, Number.MAX_VALUE, 5])).status, 'unavailable');
  assert.equal(summary.meanMoments(read([1, Number.MAX_VALUE, 5])), null);
  assert.equal(summary.meanMoments(read([1, Number.MIN_VALUE, 5])), null);
  assert.equal(summary.resolveUncertainty(read([1, Number.MAX_VALUE, 5], descriptor('mean', 'sem')), 'sd').status, 'unavailable');
});

test('readers have no shared mutable schema and work scales with records, not N', () => {
  const a = summary.createReader(descriptor());
  const b = summary.createReader(descriptor('median', 'limits', false));
  const n = Number.MAX_SAFE_INTEGER;
  const matrixA = [[1, 2, n]], matrixB = [[10, 7, 15]];
  for(let i = 0; i < 1000; i++){
    const record = a.readRecord(matrixA, 0, 0);
    const moments = summary.meanMoments(record);
    assert.equal(moments.n, n);
    close(moments.M2, 4 * (n - 1));
    assert.equal(summary.resolveUncertainty(b.readRecord(matrixB, 0, 0)).lower, 7);
    assert.equal(summary.resolveUncertainty(record, 'sd').upper, 3);
  }
  assert.deepEqual(matrixA, [[1, 2, n]]);
  assert.deepEqual(matrixB, [[10, 7, 15]]);
});


test('the exact same module loads in a browser or worker realm without DOM or CommonJS', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../../js/shared/summaryData.js'), 'utf8');
  for(const root of ['window', 'self']){
    const sandbox = {};
    sandbox[root] = sandbox;
    vm.runInNewContext(source, sandbox);
    const api = sandbox.Shared.summaryData;
    const record = api.createReader(descriptor()).readRecord([[10, 2, 4]], 0, 0);
    assert.equal(api.resolveUncertainty(record, 'sem').upper, 11);
    assert.equal(api.meanMoments(record).n, 4);
  }
});


test('mean confidence intervals share the Student-t kernel and preserve statistical eligibility', () => {
  const a = read([10, 2, 5]);
  const b = read([10, 2 / Math.sqrt(5), 5], descriptor('mean', 'sem'));
  const expected = 2.7764451051977987 * 2 / Math.sqrt(5); // SciPy t.ppf(.975, 4)
  const interval = summary.resolveUncertainty(a, 'ci');
  close(interval.lower, 10 - expected);
  close(interval.upper, 10 + expected);
  assert.equal(interval.confidenceLevel, 0.95);
  assert.deepEqual(interval, summary.resolveUncertainty(b, 'ci'));
  const huge = summary.resolveUncertainty(read([10, 2, Number.MAX_SAFE_INTEGER], descriptor('mean', 'sem')), 'ci');
  close(huge.upper, 10 + 2 * 1.959963984540054);
  close(summary.resolveUncertainty(a, 'ci', 0.9).upper, 10 + 2.13184678632665 * 2 / Math.sqrt(5));
  for(const record of [read([10, 2, 1]), read([10, '', 5]),
    read([10, 2, 5], descriptor('median', 'sd')), read([10, 2, 5], descriptor('median', 'se-median'))]){
    assert.equal(summary.resolveUncertainty(record, 'ci').status, 'unavailable');
  }
  assert.throws(() => summary.resolveUncertainty(a, 'ci', 95), RangeError);
  assert.throws(() => summary.resolveUncertainty(a, 'ci', 1), RangeError);
});

test('categorical layouts preserve dataset and group identity without extra role cells', () => {
  const column = summary.createSourceReader({format: descriptor(), layout: 'column', datasets: 2});
  const matrix = [['Control', '', '', 'Treatment', '', ''], [10, 2, 6, 14, 3, 8]];
  assert.deepEqual(column.columnGroups, [{startCol: 0, span: 3}, {startCol: 3, span: 3}]);
  assert.deepEqual([...column.records(matrix)].map(r => [r.title, r.record.cells.n.value]), [['Control', 6], ['Treatment', 8]]);
  assert.throws(() => column.validateMatrix([...matrix, matrix[1]]), RangeError);
  assert.throws(() => column.validateMatrix([['Control', 'SD', '', 'Treatment', '', ''], matrix[1]]), RangeError);
  const grouped = summary.createSourceReader({format: descriptor(), layout: 'grouped', datasets: 4, conditionsPerGroup: 2});
  assert.deepEqual(grouped.columnGroups, [{startCol: 0, span: 6}, {startCol: 6, span: 6}]);
  const data = [['D1','','','','','','D2','','','','',''], [...matrix[0], ...matrix[0]], [...matrix[1], ...matrix[1]]];
  assert.deepEqual([...grouped.records(data)].map(r => [r.groupTitle, r.title, r.group, r.condition]),
    [['D1','Control',0,0], ['D1','Treatment',0,1], ['D2','Control',1,0], ['D2','Treatment',1,1]]);
  assert.throws(() => summary.createSourceReader({format: descriptor(), layout: 'grouped', datasets: 3, conditionsPerGroup: 2}), RangeError);
});

test('XY layouts preserve X and label columns and share identical record semantics', () => {
  for(const layout of ['xy','xy-labelled']){
    const labelled = layout === 'xy-labelled';
    const source = summary.createSourceReader({format: descriptor(), layout, datasets: 2});
    const matrix = [ [ ...(labelled ? ['Label'] : []), 'Time', 'Control','','','Treatment','',''],
      [...(labelled ? ['A'] : []), 1, 10, 2, 6, 14, 3, 8],
      [...(labelled ? ['B'] : []), 2, 11, 4, 9, 15, 2, 9] ];
    assert.equal(source.prefixColumns, labelled ? 2 : 1);
    const records = [...source.records(matrix, (row,col) => row === 1 && col === source.prefixColumns + 1)];
    assert.deepEqual(records.map(r => r.x), [1,1,2,2]);
    assert.equal(records[0].label, labelled ? 'A' : undefined);
    assert.equal(records[0].record.cells.error.status, 'excluded');
    assert.equal(records[1].record.cells.error.value, 3);
    assert.throws(() => source.validateMatrix([matrix[0], matrix[1].slice(1)]), RangeError);
  }
  for(const layout of ['unknown', ['xy'], 'constructor']) assert.throws(() => summary.createSourceReader({format: descriptor(), layout, datasets: 1}), TypeError);
  assert.throws(() => summary.createSourceReader({format: descriptor(), layout: 'xy', datasets: 1, conditionsPerGroup: 1}), RangeError);
  assert.throws(() => summary.createSourceReader({format: descriptor(), layout: 'xy', datasets: Number.MAX_SAFE_INTEGER}), RangeError);
});


test('display options follow entered uncertainty, estimator and N schema', () => {
  const options = schema => summary.displayOptions(schema).map(option => option.value);
  assert.deepEqual(options(descriptor()), ['entered', 'sem', 'ci', 'none']);
  assert.deepEqual(options(descriptor('mean', 'sem')), ['entered', 'sd', 'ci', 'none']);
  for(const schema of [descriptor('mean', 'sd', false), descriptor('mean', 'sem', false),
    descriptor('median', 'sd'), descriptor('median', 'limits'), descriptor('median', 'se-median')]){
    assert.deepEqual(options(schema), ['entered', 'none']);
    assert.throws(() => summary.normalizeDisplaySettings({metric:'ci',confidenceLevel:0.95}, schema), /incompatible/);
  }
  assert.deepEqual(summary.normalizeDisplaySettings(undefined, descriptor()), {metric:'entered',confidenceLevel:0.95});
  for(const settings of [null, {}, {metric:'ci',confidenceLevel:1}, {metric:'ci',confidenceLevel:0},
    {metric:'ci',confidenceLevel:'0.95'}, {metric:'unknown',confidenceLevel:0.95}]){
    assert.throws(() => summary.normalizeDisplaySettings(settings, descriptor()), RangeError);
  }
  const value = {metric:'sd',confidenceLevel:0.99};
  const normalized = summary.normalizeDisplaySettings(value, descriptor('mean','sem'));
  assert.deepEqual(normalized, value); assert.notEqual(normalized, value);
});
