'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

global.window = global;
global.Shared = {};
require('../js/shared/dataTransforms.js');
require('../js/shared/dataViewPersistence.js');
require('../js/shared/dataViews.js');

const createOwner = (initialData = [['Value'], [1]], options = {}) =>
  global.Shared.dataViews.createManager({ componentKey: 'scatter', initialData, ...options });

function assertProtectedMatrix(matrix, expected){
  assert.equal(Array.isArray(matrix), true);
  assert.throws(() => { matrix[1][0] = -1; }, TypeError);
  assert.throws(() => { matrix.push(['unwanted']); }, TypeError);
  assert.throws(() => { matrix[1].splice(0, 1); }, TypeError);
  assert.throws(() => { delete matrix[1]; }, TypeError);
  assert.throws(() => Object.defineProperty(matrix[1], '0', { value: -1 }), TypeError);
  assert.throws(() => { Object.getOwnPropertyDescriptor(matrix, '1').value[0] = -1; }, TypeError);
  assert.throws(() => { Object.getOwnPropertyDescriptors(matrix)['1'].value[0] = -1; }, TypeError);
  assert.deepEqual(matrix, expected);
}

test('all public view-read paths protect canonical matrices without advancing a revision', () => {
  const owner = createOwner();
  const before = owner.getView('raw').revision;
  const expected = [['Value'], [1]];
  for(const matrix of [
    owner.getView('raw').data,
    owner.getActiveView().data,
    owner.getViews()[0].data,
    Object.getOwnPropertyDescriptor(owner.getView('raw'), 'data').value,
    owner.initialize(expected).data,
    owner.ensureRawView().data,
    owner.activateView('raw').data
  ]){
    assertProtectedMatrix(matrix, expected);
  }
  assert.equal(owner.getView('raw').revision, before);
  assert.deepEqual(owner.serialize({ includeData: true }).views[0].data, expected);
  owner.destroy();
});

test('public metadata and structured cells never expose owner-held objects', () => {
  const input = [['Value'], [{ nested: { labels: ['original'] } }]];
  const owner = createOwner(input);
  const raw = owner.getView('raw');
  assert.throws(() => { raw.data[1][0].nested.labels[0] = 'wrong'; }, TypeError);
  assert.throws(() => { Object.getOwnPropertyDescriptor(raw.data[1][0], 'nested').value.labels[0] = 'wrong'; }, TypeError);
  input[1][0].nested.labels[0] = 'caller edit';
  assert.equal(owner.getView('raw').data[1][0].nested.labels[0], 'original');
  const saved = owner.serialize({ includeData: true });
  saved.views[0].data[1][0].nested.labels[0] = 'archive edit';
  assert.equal(owner.getView('raw').data[1][0].nested.labels[0], 'original');
  assert.equal(owner.getView('raw').revision, 0);
  owner.destroy();
});

test('a read-only structured matrix can be used as input to another owned derived view', () => {
  const a = createOwner([['Object'], [{ value: [1, 2] }]]);
  const borrowed = a.getView('raw').data;
  const newView = a.createDerivedView({ data: borrowed, sourceViewId: 'raw', activate: false });
  assert.ok(newView);
  assert.equal(newView.data[1][0].value[0], 1);
  assert.throws(() => { newView.data[1][0].value[0] = 8; }, TypeError);
  const source = [{ special: [undefined, NaN, -0] }];
  const additional = a.createDerivedView({ data: [source], sourceViewId: 'raw', activate: false });
  const copied = a.createDerivedView({ data: additional.data, sourceViewId: 'raw', activate: false });
  assert.ok(copied);
  assert.equal(copied.data[0][0].special[0], undefined);
  assert.equal(Number.isNaN(copied.data[0][0].special[1]), true);
  assert.equal(Object.is(copied.data[0][0].special[2], -0), true);
  a.destroy();
});

test('unsupported metadata is rejected atomically instead of being shared by reference', () => {
  const a = createOwner();
  const cycle = { name: 'invalid' };
  cycle.self = cycle;
  const before = JSON.stringify(a.serialize({ includeData: true }));
  assert.throws(() => a.updateActiveFilters(cycle), /JSON-serializable/);
  assert.throws(() => a.createDerivedView({ data: [[2]], sourceViewId: 'raw',
    transformSpec: cycle, activate: false }), /JSON-serializable/);
  assert.equal(JSON.stringify(a.serialize({ includeData: true })), before);
  a.destroy();
});

test('active-view callbacks and view creation/publication returns cannot mutate the owner', () => {
  const observed = [];
  const owner = createOwner(undefined, { onActiveViewChanged: view => observed.push(view) });
  const created = owner.createDerivedView({ title: 'Computed', sourceViewId: 'raw',
    data: [['Value'], [5]], transformSpec: { type: 'runtime' }, activate: true });
  assert.ok(created);
  assert.equal(observed.length, 1);
  assertProtectedMatrix(created.data, [['Value'], [5]]);
  assertProtectedMatrix(observed[0].data, [['Value'], [5]]);
  assert.throws(() => { created.summary = { bogus: true }; }, TypeError);
  assert.throws(() => { observed[0].title = 'Changed'; }, TypeError);
  assert.equal(owner.getView(created.id).title, 'Computed');
  const published = owner.publishComputedView({ computationKey: 'analysis-result',
    sourceViewId: 'raw', expectedSourceRevision: owner.getView('raw').revision,
    data: [['Value'], [9]], transformSpec: { type: 'runtime', runtimeOnly: true },
    activate: false });
  assert.ok(published);
  assertProtectedMatrix(published.data, [['Value'], [9]]);
  assert.equal(owner.getView(published.id).data[1][0], 9);
  owner.destroy();
});

test('revisioned edits invalidate dependents, while independent owners and old borrows stay untouched', () => {
  const a = createOwner();
  const b = createOwner();
  const child = a.createDerivedView({ title: 'Result', sourceViewId: 'raw',
    data: [['Value'], [2]], transformSpec: { type: 'runtime' }, activate: false });
  const previous = a.getView('raw');
  const previousMatrix = previous.data;
  const revision = previous.revision;
  assert.equal(a.updateViewData('raw', [['Value'], [3]], { userMutation: true }), true);
  assert.equal(a.getView('raw').revision, revision + 1);
  assert.equal(a.getView(child.id).sourceDataStale, true);
  assert.equal(a.getView('raw').data[1][0], 3);
  assert.equal(previous.data[1][0], 3);
  assert.equal(previousMatrix[1][0], 1);
  assert.equal(b.getView('raw').data[1][0], 1);
  assert.equal(b.getView('raw').revision, 0);
  a.destroy(); b.destroy();
});

test('recomputed and restored matrices use the same immutable owner boundary', () => {
  const a = createOwner([['Value'], [1]]);
  const result = a.applyTransform({ type: 'add', value: 2 }, {
    sourceViewId: 'raw', transformOptions: { headerRows: 1, startCol: 0 }, activate: false
  });
  assert.equal(result.ok, true);
  assert.equal(Object.isFrozen(a.getView(result.view.id).data), true);
  a.updateViewData('raw', [['Value'], [4]]);
  const replayed = a.getView(result.view.id);
  assert.equal(replayed.sourceDataStale, false);
  assert.equal(Object.isFrozen(replayed.data), true);
  assert.equal(Object.isFrozen(replayed.data[1]), true);
  const b = createOwner();
  assert.equal(b.deserialize(a.serialize({ includeData: true }), { silent: true }), true);
  assert.equal(Object.isFrozen(b.getView('raw').data), true);
  assert.equal(Object.isFrozen(b.getView(result.view.id).data), true);
  assert.throws(() => { b.getView(result.view.id).data[1][0] = 99; }, TypeError);
  a.destroy(); b.destroy();
});

test('retained view handles remain readable and immutable after owner deserialization', () => {
  const owner = createOwner([['Payload'], [{ nested: { values: [1, 2] } }]]);
  const retained = owner.getView('raw');
  const previousMatrix = retained.data;
  const changed = createOwner([['Payload'], [{ nested: { values: [3, 4] } }]]);
  const replacement = changed.serialize({ includeData: true });
  assert.equal(owner.deserialize(replacement, { silent: true }), true);
  assert.strictEqual(retained.data, previousMatrix);
  assert.equal(retained.data[1][0].nested.values[0], 1);
  assert.throws(() => { retained.data[1][0].nested.values[0] = 99; }, TypeError);
  assert.equal(owner.getView('raw').data[1][0].nested.values[0], 3);
  owner.destroy(); changed.destroy();
});

test('large matrices are borrowed lazily with stable identity, not copied at every public read', () => {
  const rows = [['Sample', 'A', 'B']];
  for(let i = 0; i < 43198; i += 1) rows.push([`s${i}`, i, i * 2]);
  const owner = createOwner(rows);
  const one = owner.getView('raw');
  const two = owner.getView('raw');
  assert.strictEqual(one.data, two.data);
  assert.strictEqual(one.data[20000], two.data[20000]);
  assert.equal(one.data[43198][1], 43197);
  assert.throws(() => { two.data[30000][1] = 0; }, TypeError);
  assert.equal(owner.getView('raw').revision, 0);
  owner.destroy();
});
