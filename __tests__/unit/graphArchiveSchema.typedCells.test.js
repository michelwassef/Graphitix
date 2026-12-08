'use strict';

const schema = require('../../js/shared/graphArchiveSchema.js');

describe('Graphitix .graph typed raw-matrix sidecar', () => {
  test('encodes number/text ambiguity, missing cells, booleans and row shape', () => {
    const data = [[3, '3', true], [null, undefined, false], [], [''], [NaN, Infinity, -Infinity, -0]];
    const types = schema.encodeMatrixCellTypes(data);
    expect(types.version).toBe(1);
    expect(types.rows).toEqual(['nsb', '0ub', '', 's', 'NPMz']);
    const csv = [['3', '3', 'true'], ['', '', 'false'], [''], [''], ['NaN', 'Infinity', '-Infinity', '0']];
    const restored = schema.restoreTypedMatrix(csv, types);
    expect(restored).toEqual(data);
    expect(Object.is(restored[4][3], -0)).toBe(true);
  });

  test('structured cells belong to each independently restored owner', () => {
    const meta = schema.encodeMatrixCellTypes([[{ name: ['original'] }]]);
    const a = schema.restoreTypedMatrix([['[object Object]']], meta);
    const b = schema.restoreTypedMatrix([['[object Object]']], meta);
    a[0][0].name[0] = 'changed';
    expect(b[0][0].name[0]).toBe('original');
    expect(meta.objects[0][2].name[0]).toBe('original');
  });

  test('rejects structured cells that JSON would silently change', () => {
    expect(() => schema.encodeMatrixCellTypes([[{ invalid: NaN }]])).toThrow(/Unserializable/);
    expect(() => schema.encodeMatrixCellTypes([[{ invalid: undefined }]])).toThrow(/Unserializable/);
    expect(() => schema.encodeMatrixCellTypes([[new Date()]])).toThrow(/Unserializable/);
    const circular = {};
    circular.self = circular;
    expect(() => schema.encodeMatrixCellTypes([[circular]])).toThrow(/Unserializable/);
  });

  test('rejects type-code corruption and conflicting structured-cell metadata', () => {
    expect(() => schema.restoreTypedMatrix([['3']], {version: 1, rows: ['b'], objects: []})).toThrow();
    expect(() => schema.restoreTypedMatrix([['3']], {version: 1, rows: ['n!'], objects: []})).toThrow();
    expect(() => schema.restoreTypedMatrix([['3']], {version: 1, rows: ['j'], objects: []})).toThrow();
    expect(() => schema.restoreTypedMatrix([['3']], {version: 1, rows: ['n'], objects: [[0, 0, {}]]})).toThrow();
    expect(() => schema.restoreTypedMatrix([['3']], {version: 2, rows: ['n'], objects: []})).toThrow();
  });

  test('non-matrix values require JSON-stable data because they have no typed sidecar', () => {
    expect(() => schema.assertJsonStableRawData({ measurements: [2, '2', true] })).not.toThrow();
    expect(() => schema.assertJsonStableRawData([NaN])).toThrow(/losslessly/);
    expect(() => schema.assertJsonStableRawData([-0])).toThrow(/losslessly/);
    expect(() => schema.assertJsonStableRawData({ measurement: undefined })).toThrow(/losslessly/);
  });
});
