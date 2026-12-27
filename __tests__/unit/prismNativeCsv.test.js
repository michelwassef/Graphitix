'use strict';

const { parseNativeCsvRecords, parseNativeCsvRows, setCsvRecordCell, serializeCsvRecords, createNativeCsvCellWriter, nativeReplicateBounds } = require('../../js/shared/prismSourceModel.js');

const valid = [
  [
    "",
    []
  ],
  [
    "﻿",
    []
  ],
  [
    "\"\"",
    [
      [
        ""
      ]
    ]
  ],
  [
    "1\n\"\"",
    [
      [
        "1"
      ],
      [
        ""
      ]
    ]
  ],
  [
    "1\r\n\"\"",
    [
      [
        "1"
      ],
      [
        ""
      ]
    ]
  ],
  [
    "1\r\"\"",
    [
      [
        "1"
      ],
      [
        ""
      ]
    ]
  ],
  [
    "1\n",
    [
      [
        "1"
      ]
    ]
  ],
  [
    "1\n\n2",
    [
      [
        "1"
      ],
      [
        ""
      ],
      [
        "2"
      ]
    ]
  ],
  [
    "\n",
    [
      [
        ""
      ]
    ]
  ],
  [
    "﻿\"1\",\"2\"\r\n\"\",3",
    [
      [
        "1",
        "2"
      ],
      [
        "",
        "3"
      ]
    ]
  ],
  [
    "\"a\tb;c\",2",
    [
      [
        "a\tb;c",
        "2"
      ]
    ]
  ],
  [
    "\"a,b\",\"c\"\"d\"\n\"e\r\nf\",g",
    [
      [
        "a,b",
        "c\"d"
      ],
      [
        "e\r\nf",
        "g"
      ]
    ]
  ],
  [
    ",,",
    [
      [
        "",
        "",
        ""
      ]
    ]
  ],
  [
    "1,",
    [
      [
        "1",
        ""
      ]
    ]
  ],
  [
    "\"1\",2\n3,4\r5,6\r\n",
    [
      [
        "1",
        "2"
      ],
      [
        "3",
        "4"
      ],
      [
        "5",
        "6"
      ]
    ]
  ]
];

test.each(valid)('native CSV decodes physical records and retains lexical tokens (%j)', (text, expected) => {
  expect(parseNativeCsvRows(text)).toEqual(expected);
  const records = parseNativeCsvRecords(text, true);
  expect(records.map(record => record.cells)).toEqual(expected);
  expect(records.map(record => record.raw + record.ending).join('')).toBe(text.replace(/^\uFEFF/, ''));
  expect(parseNativeCsvRecords(text)).toEqual(expected.map(cells => ({ cells })));
});

test.each(['"1', '1"2', '"1"x', '""x', '"1" "2"'])('native CSV rejects ambiguous quoting (%j)', text => {
  expect(() => parseNativeCsvRows(text)).toThrow(/Prism table CSV/);
  expect(() => parseNativeCsvRecords(text, true)).toThrow(/Prism table CSV/);
});

test('native CSV retains per-field tokens independently of decoded values', () => {
  const [record] = parseNativeCsvRecords('\uFEFF"1","a,b","c""d",\r\n', true);
  expect(record).toEqual({ cells: ['1', 'a,b', 'c"d', ''],
    rawFields: ['"1"', '"a,b"', '"c""d"', ''], raw: '"1","a,b","c""d",', ending: '\r\n' });
});

const sourceBytes = text => new TextEncoder().encode(text);
const write = (original, change) => {
  const records = parseNativeCsvRecords(original, true);
  change(records);
  return serializeCsvRecords(records, original, sourceBytes(original));
};

test.each(['\n', '\r\n', '\r'])('native CSV preserves a cleared terminal single-field record (%j)', ending => {
  const original = '1' + ending + '"2"';
  const after = write(original, rows => {
    expect(createNativeCsvCellWriter(rows, 1)(1, 0, 0, 1, '')).toBe(true);
    expect(nativeReplicateBounds(rows, 0)).toEqual({ firstRow: 0, lastRow: 0 });
  });
  expect(after).toBe('1' + ending + '""');
  expect(parseNativeCsvRows(after)).toEqual([['1'], ['']]);
});

test.each(['2', '\uFEFF2', '"2"', '\uFEFF"2"'])('native CSV preserves a cleared sole record and optional BOM (%j)', original => {
  const after = write(original, rows => {
    expect(createNativeCsvCellWriter(rows, 1)(0, 0, 0, 1, '')).toBe(true);
    expect(nativeReplicateBounds(rows, 0)).toEqual({ firstRow: -1, lastRow: -1 });
  });
  expect(after).toBe((original.charCodeAt(0) === 0xfeff ? '\uFEFF' : '') + '""');
  expect(parseNativeCsvRows(after)).toEqual([['']]);
});

test.each(['\n', '\r\n', '\r'])('native CSV appends to both terminated and unterminated records (%j)', ending => {
  for (const terminated of [false, true]) {
    const original = '\uFEFF"1",2' + ending + '3,"4"' + (terminated ? ending : '');
    const after = write(original, rows => {
      rows.push({ cells: ['', ''], raw: null, ending: '' });
      setCsvRecordCell(rows[2], 0, '5', 2);
    });
    expect(after).toBe('\uFEFF"1",2' + ending + '3,"4"' + ending + '5,' + (terminated ? ending : ''));
    expect(parseNativeCsvRows(after)).toEqual([['1', '2'], ['3', '4'], ['5', '']]);
  }
});

test('native CSV preserves quoted peer fields and exact mixed record endings after multiple writes', () => {
  const original = '\uFEFF"label\t;","1","a""b"\r\n"line\r\nbreak",2,"3"\n4,5,"6"';
  const after = write(original, rows => {
    setCsvRecordCell(rows[0], 1, '8', 3);
    setCsvRecordCell(rows[1], 1, '9', 3);
    setCsvRecordCell(rows[1], 2, '10', 3);
  });
  expect(after).toBe('\uFEFF"label\t;",8,"a""b"\r\n"line\r\nbreak",9,10\n4,5,"6"');
  expect(parseNativeCsvRows(after)).toEqual([['label\t;', '8', 'a"b'], ['line\r\nbreak', '9', '10'], ['4', '5', '6']]);
});

test('native CSV writes quoted edited fields without changing adjacent lexical tokens', () => {
  const original = '"a",2,"3"\r\n';
  const after = write(original, rows => setCsvRecordCell(rows[0], 1, 'x,"y"\r\nz', 3));
  expect(after).toBe('"a","x,""y""\r\nz","3"\r\n');
  expect(parseNativeCsvRows(after)).toEqual([['a', 'x,"y"\r\nz', '3']]);
});

test.each(['', '"3"'])('native CSV keeps a cleared LF record separate from the preceding CR before %j', suffix => {
  const original = '\uFEFF"1"\r2\n' + suffix;
  const after = write(original, rows => {
    expect(createNativeCsvCellWriter(rows, 1)(1, 0, 0, 1, '')).toBe(true);
  });
  expect(after).toBe('\uFEFF"1"\r""\n' + suffix);
  const rows = parseNativeCsvRecords(after);
  expect(rows.map(row => row.cells)).toEqual(suffix ? [['1'], [''], ['3']] : [['1'], ['']]);
  expect(nativeReplicateBounds(rows, 0)).toEqual({ firstRow: 0, lastRow: suffix ? 2 : 0 });
});

test('native CSV retains an empty terminated record when clearing a cell', () => {
  const after = write('1\n2\n', rows => {
    expect(createNativeCsvCellWriter(rows, 1)(1, 0, 0, 1, '')).toBe(true);
    expect(nativeReplicateBounds(rows, 0)).toEqual({ firstRow: 0, lastRow: 0 });
  });
  expect(after).toBe('1\n\n');
  expect(parseNativeCsvRows(after)).toEqual([['1'], ['']]);
});

test('native CSV no-op round trip retains BOM, blank rows and field spelling', () => {
  const original = '\uFEFF"1",""\r\n,\n"3","4"\r5,"6"';
  expect(write(original, () => {})).toBe(original);
});

test('native physical cell transaction retains numeric whitespace no-ops and untouched field tokens', () => {
  const original = '\uFEFF"1",2,"label"\r\n3,4,"other"';
  const rows = parseNativeCsvRecords(original, true);
  const edit = createNativeCsvCellWriter(rows, 3);
  expect(edit(0,0,0,1,' 1 ')).toBe(false);
  expect(edit(0,1,0,1,' 2 ')).toBe(false);
  expect(serializeCsvRecords(rows,original,sourceBytes(original))).toBe(original);
  expect(edit(1,1,0,1,'   ')).toBe(true);
  expect(edit(1,1,0,1,'')).toBe(false);
  expect(serializeCsvRecords(rows,original,sourceBytes(original))).toBe('\uFEFF"1",2,"label"\r\n3,,"other"');
});

test('native physical cell transaction preserves literal text and rejects conflicting duplicate writes', () => {
  const rows = parseNativeCsvRecords('"label",2',true);
  const edit = createNativeCsvCellWriter(rows,2);
  expect(edit(0,0,0,1,' label ','text')).toBe(true);
  expect(edit(0,0,0,1,' label ','text')).toBe(false);
  expect(() => edit(0,0,0,1,'label','text')).toThrow(/Conflicting/);
  expect(rows[0].cells).toEqual([' label ','2']);
});

test.each([[-1,0,0,1],[0,-1,0,1],[0,0,-1,1],[0,0,1,1],[0,1,1,2],[0,0,0,0],[0.5,0,0,1]])(
  'native physical cell transaction rejects invalid dataset-relative coordinates (%j)', (row,start,rep,count) => {
    const rows = parseNativeCsvRecords('1,2',true);
    expect(() => createNativeCsvCellWriter(rows,2)(row,start,rep,count,'99')).toThrow(/coordinate/);
    expect(rows[0].cells).toEqual(['1','2']);
  });

test.each(['NaN','Infinity','1e999','2x','0x10','1,2'])('native numeric cell transaction rejects nondecimal values (%j)', raw => {
  const rows = parseNativeCsvRecords('1',true);
  expect(() => createNativeCsvCellWriter(rows,1)(0,0,0,1,raw)).toThrow(/finite numeric/);
  expect(rows[0].cells).toEqual(['1']);
});

test('native physical writes append only authored cells and recompute replicate bounds', () => {
  const original='1,2\n,3';
  const rows=parseNativeCsvRecords(original,true);
  const edit=createNativeCsvCellWriter(rows,2);
  expect(edit(8,0,0,1,' ')).toBe(false);
  expect(rows).toHaveLength(2);
  expect(edit(3,0,0,1,'-2.5e-2')).toBe(true);
  expect(rows).toHaveLength(4);
  expect(nativeReplicateBounds(rows,0)).toEqual({firstRow:0,lastRow:3});
  expect(nativeReplicateBounds(rows,1)).toEqual({firstRow:0,lastRow:1});
  expect(edit(0,1,0,1,'')).toBe(true);
  expect(edit(1,1,0,1,'')).toBe(true);
  expect(nativeReplicateBounds(rows,1)).toEqual({firstRow:-1,lastRow:-1});
  expect(serializeCsvRecords(rows,original,sourceBytes(original))).toBe('1,\n,\n,\n-2.5e-2,');
});


